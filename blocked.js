const returnButton = document.querySelector("#return");
const messageElement = document.querySelector("#message");

returnButton.addEventListener("click", async () => {
  returnButton.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: "returnToLockedTab" });
    if (result?.error) throw new Error(result.error);
    messageElement.textContent = "Returning to your problem…";
  } catch (error) {
    messageElement.textContent = error.message || "Could not return to the problem tab.";
    returnButton.disabled = false;
  }
});
