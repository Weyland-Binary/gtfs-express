/** A file the browser saves under `name`. */
export const saveFile = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The download reads the address after the click.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
