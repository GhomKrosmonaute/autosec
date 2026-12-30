import "@fontsource-variable/familjen-grotesk";

const text = document.getElementById("text");
if (text)
  text.textContent = decodeURIComponent(location.hash.slice(1))
    // Keeps a phone number on one line.
    .replace(/(?<=\d) (?=\d)/g, "\u00a0");
document.getElementById("close")?.addEventListener("click", () => window.close());
