export async function shareReport(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = `autosec-${name}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}
