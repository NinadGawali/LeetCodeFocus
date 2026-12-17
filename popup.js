const statusElement = document.querySelector("#status");
const minutesInput = document.querySelector("#minutes");
const startButton = document.querySelector("#start");
const stopButton = document.querySelector("#stop");
const countdownElement = document.querySelector("#countdown");
let focusState = { focus: false, lockUntil: 0 };

function remainingLabel(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function render() {
  const locked = focusState.focus && focusState.lockUntil > Date.now();
  startButton.disabled = locked;
  stopButton.disabled = !focusState.focus || locked;
  minutesInput.disabled = locked;
  if (locked) {
    const remaining = focusState.lockUntil - Date.now();
    const minutes = Math.ceil(remaining / 60000);
    statusElement.textContent = `Locked for ${minutes} more minutes.`;
    countdownElement.textContent = `Time remaining: ${remainingLabel(remaining)}`;
  } else {
    if (focusState.focus) statusElement.textContent = "The focus timer has expired.";
    countdownElement.textContent = "";
  }
}

async function refresh() {
  try {
    const state = await chrome.runtime.sendMessage({ type: "getState" });
    if (state?.error) throw new Error(state.error);
    focusState = state;
    if (!focusState.focus && Number.isInteger(state.defaultMinutes)) {
      minutesInput.value = String(state.defaultMinutes);
    }
    render();
  } catch (error) {
    statusElement.textContent = error.message || "Could not read the focus session.";
  }
}

startButton.addEventListener("click", async () => {
  startButton.disabled = true;
  statusElement.textContent = "Starting focus…";
  try {
    const result = await chrome.runtime.sendMessage({
      type: "start",
      minutes: Number(minutesInput.value)
    });
    if (result?.error) throw new Error(result.error);
    focusState = result;
    statusElement.textContent = "Focus session started.";
    render();
  } catch (error) {
    statusElement.textContent = error.message || "Could not start focus.";
    startButton.disabled = false;
  }
});

stopButton.addEventListener("click", async () => {
  try {
    const result = await chrome.runtime.sendMessage({ type: "stop" });
    if (result?.error) throw new Error(result.error);
    if (!result.stopped) {
      statusElement.textContent = `Locked for ${Math.ceil(result.remaining / 60000)} more minutes.`;
      return;
    }
    focusState = { focus: false, lockUntil: 0 };
    statusElement.textContent = "Focus session stopped.";
    render();
  } catch (error) {
    statusElement.textContent = error.message || "Could not stop the session.";
  }
});

void refresh();
window.setInterval(render, 1000);
