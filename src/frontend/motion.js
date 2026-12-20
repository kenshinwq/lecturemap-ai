// Whether the site may move. The system setting decides, until the student chooses for this site.
const KEY = "motion";
const system = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;

function saved() {
  try { return localStorage.getItem(KEY); } catch { return null; } // storage can be blocked
}

function apply() {
  root.classList.toggle("calm", saved() ? saved() === "off" : system.matches);
  dispatchEvent(new Event("motion"));
}

export const calm = () => root.classList.contains("calm");
/** The system asks for less motion and the student has not decided yet. */
export const undecided = () => system.matches && !saved();

export function allowMotion(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (error) { console.warn("The choice is not saved", error); }
  root.classList.toggle("calm", !on);
  dispatchEvent(new Event("motion"));
}

/** The button in the footer. It also stops the slow sway of the maps. */
export function motionButton(button) {
  const label = () => { button.textContent = calm() ? "Включить анимации" : "Выключить анимации"; };
  button.addEventListener("click", () => allowMotion(calm()));
  addEventListener("motion", label);
  label();
}

system.addEventListener("change", apply);
apply();
