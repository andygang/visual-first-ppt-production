# Local Asset Display

Use these rules whenever a bundled image must be visible in a user-facing response.

1. Resolve the asset relative to the skill directory and verify that the file exists and is readable.
2. Treat bundled assets as prevalidated. Do not load them through a separate image-view or inspection tool during normal approval turns. Inspect only when an asset is new, replaced, unreadable, or fails to render.
3. Convert the resolved absolute path to forward slashes. Never place Windows backslashes in a Markdown image destination.
4. Render the image on its own Markdown line using `![descriptive alt text](<absolute-path>)`. Always wrap the destination in angle brackets so paths containing spaces remain valid.
5. Emit the Markdown image line directly in the response. Do not place it in a code fence, inline code, quotation, or plain-text example.
6. Do not use `file://`, a relative path, a clickable file link, or a printed filesystem path as a substitute for the rendered image.
7. Embed the image again in the final response of the approval turn. An image visible only in commentary, tool output, or the processing area does not count.
8. If the final response cannot render the local image, report the rendering blocker and do not request approval. Never fall back to showing only the path.
9. A raw image tag, filesystem path, clickable link, or tool preview does not count as visible approval content. Request approval only after the image itself is rendered in the final response.

Correct form for a path containing spaces:

```text
![四类PPT设计逻辑](<C:/absolute/skill/path/assets/Infographic of 4 Types of PowerPoint Design Features.png>)
```

Correct form for a path without spaces:

```text
![风格参考](<C:/absolute/skill/path/assets/call_RY3W5.png>)
```

The examples show syntax only. Resolve the current installation path at runtime; never hardcode a user-specific skill location.
