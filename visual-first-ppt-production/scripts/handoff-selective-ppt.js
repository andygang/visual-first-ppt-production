#!/usr/bin/env node

"use strict";

const fs=require("fs");
const path=require("path");
const {spawnSync}=require("child_process");
const {
  readState,writeState,validateGate,startSelectiveHandoff,recordWorkbenchOpened,
  startSelectiveImport,recordSelectiveImport,completeSelectiveHandoff,recordHandoffFailure
}=require("./lib/workflow-state");

function parseArgs(argv){
  const options={quality:"balanced"};
  for(let index=0;index<argv.length;index++){
    const value=argv[index];
    if(value==="--state")options.statePath=argv[++index];
    else if(value==="--plugin-root")options.pluginRoot=argv[++index];
    else if(value==="--quality")options.quality=argv[++index];
    else if(value==="--result")options.resultPath=argv[++index];
    else if(value==="--no-open")options.noOpen=true;
    else throw new Error(`Unknown option: ${value}`);
  }
  if(!options.statePath||!options.pluginRoot)throw new Error("--state and --plugin-root are required");
  if(!["fast","balanced","high-quality"].includes(options.quality))throw new Error("--quality must be fast, balanced, or high-quality");
  return options;
}

function lastJsonLine(stdout){
  const lines=String(stdout||"").trim().split(/\r?\n/).reverse();
  for(const line of lines){
    try{return JSON.parse(line)}catch{}
  }
  throw new Error("Selective Editable PPT did not return a machine-readable result");
}

function writeResult(resultPath,result){
  const resolved=path.resolve(resultPath);
  fs.mkdirSync(path.dirname(resolved),{recursive:true});
  fs.writeFileSync(resolved,`${JSON.stringify(result,null,2)}\n`,"utf8");
  return resolved;
}

const options=parseArgs(process.argv.slice(2));
const statePath=path.resolve(options.statePath);
const pluginRoot=path.resolve(options.pluginRoot);
const startFile=path.join(pluginRoot,"scripts","start.cmd");
if(!fs.existsSync(startFile))throw new Error(`Selective Editable PPT official start entry was not found: ${startFile}`);
let loaded=readState(statePath);
validateGate(loaded.state,"selective-handoff");
const pdf=loaded.state.artifacts.pdf;
startSelectiveHandoff(loaded.state,"Approved PDF locked; Selective Editable PPT handoff started");
writeState(statePath,loaded.state);

try{
  const args=["/d","/s","/c",startFile,"--import-pdf",pdf.pdfPath,"--expected-sha256",pdf.sha256,"--quality",options.quality];
  if(options.noOpen)args.push("--no-open");
  const run=spawnSync("cmd.exe",args,{cwd:pluginRoot,encoding:"utf8",windowsHide:true,maxBuffer:64*1024*1024});
  if(run.status!==0)throw new Error(String(run.stderr||run.stdout||`start.cmd exited ${run.status}`).trim());
  const result=lastJsonLine(run.stdout);
  if(result.ok!==true)throw new Error(result.error||"Selective Editable PPT handoff failed");
  if(!result.import||result.import.status!=="imported")throw new Error("Workbench opened but the approved PDF import did not complete");
  const resultPath=writeResult(options.resultPath||path.join(path.dirname(statePath),"selective-ppt-handoff-result.json"),result);
  loaded=readState(statePath);
  recordWorkbenchOpened(loaded.state,result.url,"Official workbench entry returned a healthy local URL");
  startSelectiveImport(loaded.state,options.quality,"Approved PDF import submitted to the workbench");
  recordSelectiveImport(loaded.state,resultPath,"Plugin reported all approved PDF pages imported in original order");
  completeSelectiveHandoff(loaded.state,"Workbench opened and approved PDF import verified");
  writeState(statePath,loaded.state);
  process.stdout.write(`${JSON.stringify({ok:true,state:statePath,currentStage:loaded.state.currentStage,resultPath,...result})}\n`);
}catch(error){
  loaded=readState(statePath);
  if(["selective_workbench_starting","selective_workbench_opened","selective_pdf_importing"].includes(loaded.state.currentStage)){
    recordHandoffFailure(loaded.state,loaded.state.currentStage,error.message,true,"Selective Editable PPT handoff command failed");
    writeState(statePath,loaded.state);
  }
  process.stderr.write(`${error.message||error}\n`);
  process.exitCode=1;
}
