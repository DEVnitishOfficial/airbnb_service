// Draws the design board's top navigation, marking the current page.
(function () {
  const pages = [
    ["index.html", "Overview"],
    ["foundations.html", "Foundations"],
    ["components.html", "Components"],
    ["screens-discover.html", "Discover"],
    ["screens-auth.html", "Sign in"],
    ["screens-booking.html", "Booking & payment"],
    ["screens-account.html", "Trips & reviews"],
    ["screens-admin.html", "Admin"],
    ["screens-states.html", "States"],
    ["screens-mobile.html", "Mobile"],
  ];
  const here = location.pathname.split("/").pop() || "index.html";
  const bar = document.createElement("div");
  bar.className = "board-top";
  bar.innerHTML =
    '<div class="brand"><span class="logo-mark" style="width:24px;height:24px;border-radius:7px"><i data-icon="home" class="icon-sm"></i></span> Staywise design board</div><nav>' +
    pages.map(([href, label]) => `<a href="${href}"${href === here ? ' class="is-active"' : ""}>${label.replace("&", "&amp;")}</a>`).join("") +
    "</nav>";
  document.body.prepend(bar);
})();
