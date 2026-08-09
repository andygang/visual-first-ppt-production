#!/usr/bin/env node

/*
 * Assemble ordered PNG/JPEG slide images into an image-only PDF.
 * This script is container assembly only: it does not edit, crop, overlay,
 * redraw, or otherwise modify the source slide images.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let PDFDocument;
try {
  ({ PDFDocument } = require('pdf-lib'));
} catch (error) {
  console.error('Cannot load pdf-lib. Load the workspace dependencies and expose their Node.js modules through NODE_PATH.');
  process.exit(2);
}

function usage() {
  console.error([
    'Usage:',
    '  node assemble-image-pdf.js --output <deck.pdf> --width <delivery-width> --height <delivery-height> [--record <assembly.json>] [--ratio <W:H>] [--force] <page-01.png> <page-02.png> ...',
    '',
    'Options:',
    '  --output <path>   Required output PDF path.',
    '  --record <path>   Optional JSON assembly-record output path.',
    '  --ratio <W:H>     Expected page ratio. Default: 16:9.',
    '  --width/--height  Exact delivery PDF page box. Source rasters may differ after generated-geometry validation.',
    '  --force           Allow replacement of an existing output PDF.',
  ].join('\n'));
}

function parseArgs(argv) {
  const options = { ratio: '16:9', force: false, images: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--output') {
      options.output = argv[++index];
    } else if (value === '--record') {
      options.record = argv[++index];
    } else if (value === '--ratio') {
      options.ratio = argv[++index];
    } else if (value === '--width') {
      options.width = Number(argv[++index]);
    } else if (value === '--height') {
      options.height = Number(argv[++index]);
    } else if (value === '--force') {
      options.force = true;
    } else if (value === '--help' || value === '-h') {
      usage();
      process.exit(0);
    } else if (value.startsWith('--')) {
      throw new Error(`Unknown option: ${value}`);
    } else {
      options.images.push(value);
    }
  }
  if (!options.output || options.images.length === 0 || !Number.isInteger(options.width) || !Number.isInteger(options.height)) {
    usage();
    throw new Error('An output path and at least one image are required.');
  }
  const ratioMatch = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(options.ratio);
  if (!ratioMatch) {
    throw new Error(`Invalid ratio: ${options.ratio}`);
  }
  options.expectedRatio = Number(ratioMatch[1]) / Number(ratioMatch[2]);
  if (options.width < 1 || options.height < 1) throw new Error('--width and --height must be positive integers');
  return options;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function embedImage(pdf, filePath, bytes) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.png') return pdf.embedPng(bytes);
  if (extension === '.jpg' || extension === '.jpeg') return pdf.embedJpg(bytes);
  throw new Error(`Unsupported image format: ${filePath}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const outputPath = path.resolve(options.output);
  const imagePaths = options.images.map((value) => path.resolve(value));

  if (fs.existsSync(outputPath) && !options.force) {
    throw new Error(`Output already exists. Use --force to replace it: ${outputPath}`);
  }
  for (const imagePath of imagePaths) {
    if (!fs.existsSync(imagePath) || !fs.statSync(imagePath).isFile()) {
      throw new Error(`Image does not exist: ${imagePath}`);
    }
  }

  const pdf = await PDFDocument.create();
  const pages = [];
  const canonicalSize = { width: options.width, height: options.height };

  for (const imagePath of imagePaths) {
    const bytes = fs.readFileSync(imagePath);
    const image = await embedImage(pdf, imagePath, bytes);
    const ratio = image.width / image.height;
    if (Math.abs(ratio - options.expectedRatio) > 0.01) {
      throw new Error(`Aspect ratio mismatch for ${imagePath}: ${image.width}x${image.height}`);
    }
    const normalized = image.width !== canonicalSize.width || image.height !== canonicalSize.height;
    const page = pdf.addPage([canonicalSize.width, canonicalSize.height]);
    page.drawImage(image, { x: 0, y: 0, width: canonicalSize.width, height: canonicalSize.height });
    pages.push({
      source: imagePath,
      width: image.width,
      height: image.height,
      pdfWidth: canonicalSize.width,
      pdfHeight: canonicalSize.height,
      normalized,
      sha256: sha256(bytes),
    });
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, await pdf.save({ useObjectStreams: false }));

  const check = await PDFDocument.load(fs.readFileSync(outputPath));
  if (check.getPageCount() !== pages.length) {
    throw new Error(`PDF page count mismatch: ${check.getPageCount()} vs ${pages.length}`);
  }
  check.getPages().forEach((page, index) => {
    const size = page.getSize();
    if (size.width !== pages[index].pdfWidth || size.height !== pages[index].pdfHeight) {
      throw new Error(`PDF page size mismatch at page ${index + 1}`);
    }
  });

  const record = {
    script: path.basename(__filename),
    output: outputPath,
    pageCount: pages.length,
    dimensions: `${canonicalSize.width}x${canonicalSize.height}`,
    ratio: options.ratio,
    deliveryMapping: 'whole-image-fit-to-pdf-page',
    normalizedPages: pages.filter((page) => page.normalized).map((page) => ({ source: page.source, from: `${page.width}x${page.height}`, to: `${page.pdfWidth}x${page.pdfHeight}` })),
    pages,
  };
  if (options.record) {
    const recordPath = path.resolve(options.record);
    fs.mkdirSync(path.dirname(recordPath), { recursive: true });
    fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    record.record = recordPath;
  }
  console.log(JSON.stringify(record));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
