
// BRIGADE SETTINGS

const setupForm = document.getElementById("setupForm");
const brigadeName = document.getElementById("brigadeName");
const brigadeCode = document.getElementById("brigadeCode");
const setupStatus = document.getElementById("setupStatus");


// LOAD SAVED SETTINGS

let brigadeSettings = {};

try {
  brigadeSettings = JSON.parse(
    localStorage.getItem("turnoutSetupV6")
  ) || {};
} catch {
  brigadeSettings = {};
}

brigadeName.value = brigadeSettings.name || "";
brigadeCode.value = brigadeSettings.code || "";


// SAVE SETTINGS

setupForm.addEventListener("submit", event => {
  event.preventDefault();

  brigadeSettings.name = brigadeName.value.trim();
  brigadeSettings.code = brigadeCode.value.trim().toUpperCase();

  try {
    localStorage.setItem(
      "turnoutSetupV6",
      JSON.stringify(brigadeSettings)
    );

    brigadeCode.value = brigadeSettings.code;
    setupStatus.textContent = "Brigade settings saved.";
  } catch {
    setupStatus.textContent = "Unable to save settings.";
  }
});
