const root = document.getElementById("loader");
const bar = document.getElementById("loader-bar");
const label = document.getElementById("loader-label");
const retry = document.getElementById("loader-retry");

retry?.addEventListener("click", () => window.location.reload());

export function setLoader(text, amount = 0) {
  if (!root || root.classList.contains("done")) return;
  if (label && text) label.textContent = text;
  if (bar) bar.style.width = `${Math.max(0, Math.min(1, amount)) * 100}%`;
}

export function finishLoader() {
  if (!root) return;
  setLoader("Ready", 1);
  root.classList.add("done");
  window.setTimeout(() => root.remove(), 400);
}

export function failLoader(text) {
  if (!root) return;
  root.classList.remove("done");
  if (label) label.textContent = text;
  if (bar) bar.style.width = "100%";
  bar?.classList.add("error");
  if (retry) retry.hidden = false;
}