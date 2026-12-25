
// PAGE NAVIGATION

const tabs = document.querySelectorAll("nav button");
const pages = document.querySelectorAll("main > section");

function showPage(pageName) {
  pages.forEach(page => {
    page.hidden = page.id !== pageName;
  });

  tabs.forEach(tab => {
    tab.classList.toggle(
      "active",
      tab.dataset.page === pageName
    );
  });

  window.scrollTo(0, 0);
}

tabs.forEach(tab => {
  tab.addEventListener("click", () => {
    showPage(tab.dataset.page);
  });
});


// LIGHT AND DARK MODE

const themeButton = document.getElementById("themeButton");

function setTheme(dark) {
  document.body.classList.toggle("dark", dark);

  themeButton.textContent = dark
    ? "Light mode"
    : "Dark mode";

  localStorage.setItem("turnoutTheme", dark ? "dark" : "light");
}

themeButton.addEventListener("click", () => {
  setTheme(!document.body.classList.contains("dark"));
});


// BRIGADE SETUP

const setup = document.getElementById("setup");

document.getElementById("setupButton")
  .addEventListener("click", () => {
    setup.showModal();
  });

document.getElementById("closeSetup")
  .addEventListener("click", () => {
    setup.close();
  });


// START THE APP

setTheme(localStorage.getItem("turnoutTheme") === "dark");
showPage("event");
