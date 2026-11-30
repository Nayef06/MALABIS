export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

export function asId(value) {
  return String(value?._id ?? value);
}

export function imageForm(fields = {}, { buffer = PNG, type = "image/png", filename = "item.png" } = {}) {
  const body = new FormData();
  body.append("image", new Blob([buffer], { type }), filename);
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  return body;
}

export function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
