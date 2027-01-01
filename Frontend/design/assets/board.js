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
  // Static markup only; page labels go in as text, so they never need escaping.
  bar.innerHTML =
    '<div class="brand"><span class="logo-mark" style="width:24px;height:24px;border-radius:7px"><i data-icon="home" class="icon-sm"></i></span> Staywise design board</div>';
  const nav = document.createElement("nav");
  for (const [href, label] of pages) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = label;
    if (href === here) {
      a.className = "is-active";
      a.setAttribute("aria-current", "page");
    }
    nav.append(a);
  }
  bar.append(nav);
  document.body.prepend(bar);
})();
