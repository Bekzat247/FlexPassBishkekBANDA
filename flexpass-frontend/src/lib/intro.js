const INTRO_KEY = "fp_intro_complete";

export function hasCompletedIntro() {
  try {
    return localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

export function completeIntro() {
  try {
    localStorage.setItem(INTRO_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function resetIntro() {
  try {
    localStorage.removeItem(INTRO_KEY);
    return true;
  } catch {
    return false;
  }
}
