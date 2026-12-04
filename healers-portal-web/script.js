/* Healers Institution — Web Portal Interactive Behaviors */
document.addEventListener("DOMContentLoaded", () => {
  // Sticky navbar elevation
  const navbar = document.querySelector(".navbar");
  if (navbar) {
    const onScroll = () => {
      navbar.classList.toggle("scrolled", window.scrollY > 12);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // Mobile navigation toggle
  const menuBtn = document.querySelector(".menu-toggle");
  if (menuBtn && navbar) {
    menuBtn.addEventListener("click", () => {
      const open = navbar.classList.toggle("menu-open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });

    navbar.querySelectorAll(".nav-links a").forEach((link) => {
      link.addEventListener("click", () => {
        navbar.classList.remove("menu-open");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  // App ecosystem role tabs (Landing page)
  const roleTabs = document.querySelectorAll(".role-tab");
  const rolePanels = document.querySelectorAll(".role-panel");
  if (roleTabs.length && rolePanels.length) {
    roleTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.dataset.role;
        roleTabs.forEach((t) => {
          const isActive = t === tab;
          t.classList.toggle("active", isActive);
          t.setAttribute("aria-selected", String(isActive));
        });
        rolePanels.forEach((panel) => {
          panel.classList.toggle("active", panel.dataset.panel === target);
        });
      });
    });
  }

  // FAQ accordion
  const faqTriggers = document.querySelectorAll(".faq-trigger");
  faqTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const item = trigger.closest(".faq-item");
      const wasOpen = item.classList.contains("open");
      document.querySelectorAll(".faq-item.open").forEach((openItem) => {
        openItem.classList.remove("open");
        const btn = openItem.querySelector(".faq-trigger");
        if (btn) btn.setAttribute("aria-expanded", "false");
      });
      if (!wasOpen) {
        item.classList.add("open");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
  });

  // Consultation inquiry form handler (static demo / ready to wire to API or form service)
  const inquiryForm = document.getElementById("consultation-form");
  const formStatus = document.getElementById("form-status");
  if (inquiryForm && formStatus) {
    inquiryForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const parentName = inquiryForm.querySelector("[name='parentName']")?.value.trim() || "Parent";
      const service = inquiryForm.querySelector("[name='department']")?.value || "child therapy";
      formStatus.textContent =
        `Thank you, ${parentName}. Your consultation inquiry for ${service} has been recorded. ` +
        `Our care coordinators at Healers Institution will contact you during clinic hours (Mon–Fri, 9:00 AM – 5:00 PM).`;
      formStatus.className = "form-status success";
      inquiryForm.reset();
    });
  }

  // Privacy Policy Table of Contents active highlighting
  const tocLinks = document.querySelectorAll(".policy-toc a");
  const policySections = document.querySelectorAll(".policy-section[id]");
  if (tocLinks.length && policySections.length && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("id");
            tocLinks.forEach((a) => {
              a.classList.toggle("active", a.getAttribute("href") === `#${id}`);
            });
          }
        });
      },
      { rootMargin: "-20% 0px -65% 0px" }
    );
    policySections.forEach((sec) => observer.observe(sec));
  }

  // Print Privacy Policy button
  const printBtn = document.getElementById("print-policy-btn");
  if (printBtn) {
    printBtn.addEventListener("click", () => window.print());
  }
});
