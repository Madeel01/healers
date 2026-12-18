/* Healers Institution — Web Portal Interactive Behaviors */

// Configurable Backend API Base URL (override via window.HEALERS_API_BASE_URL if needed)
// const API_BASE_URL =
//   window.HEALERS_API_BASE_URL ||
//   (window.location.hostname === "localhost" ||
//   window.location.hostname === "127.0.0.1"
//     ? "http://localhost:5000/api"
//     : "https://voicyz.ai/api");
const API_BASE_URL = "https://voicyz.ai/api";
const formatPKR = (amount) => {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "PKR 0";
  const rounded = Math.round(num * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.001;
  return `PKR ${(isWhole ? Math.round(rounded) : rounded).toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: isWhole ? 0 : 2,
  })}`;
};

const formatReadableDate = (dateStr) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getLocalTodayKey = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const escapeHtml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const showAlert = ({ icon = "info", title = "", text = "", html = "" }) => {
  if (typeof window.Swal !== "undefined" && typeof window.Swal.fire === "function") {
    return window.Swal.fire({
      icon,
      title,
      ...(html ? { html } : { text }),
      confirmButtonColor: "#005086",
      confirmButtonText: "OK",
    });
  }
  window.alert(title ? `${title}\n${text}` : text);
  return Promise.resolve();
};

document.addEventListener("DOMContentLoaded", () => {
  /* ========================================================================
     1. PURE CLEAN URL NAVIGATION (No .html, No #hash in browser address bar)
     ======================================================================== */
  const isFileProtocol = window.location.protocol === "file:";
  const currentPageName = window.location.pathname
    .toLowerCase()
    .includes("privacy-policy")
    ? "privacy-policy"
    : "home";

  const scrollToSection = (sectionId) => {
    if (!sectionId) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const targetEl = document.getElementById(sectionId);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Strip .html and #hash from address bar on initial load
  const initialHash = window.location.hash ? window.location.hash.slice(1) : "";
  if (!isFileProtocol && window.history && window.history.replaceState) {
    let cleanPath = window.location.pathname;
    if (cleanPath.endsWith("/index.html")) {
      cleanPath = cleanPath.slice(0, -10) || "/";
    } else if (cleanPath.endsWith(".html")) {
      cleanPath = cleanPath.slice(0, -5);
    }
    if (
      cleanPath !== window.location.pathname ||
      window.location.hash
    ) {
      window.history.replaceState(null, "", cleanPath + window.location.search);
    }
  } else if (window.location.hash && window.history && window.history.replaceState) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  // Handle deferred cross-page scroll or initial hash scroll
  let pendingScroll = "";
  try {
    pendingScroll = window.sessionStorage.getItem("healers_pending_scroll") || "";
    if (pendingScroll) {
      window.sessionStorage.removeItem("healers_pending_scroll");
    }
  } catch (_) {}

  const targetInitialSection = pendingScroll || initialHash;
  if (targetInitialSection) {
    setTimeout(() => scrollToSection(targetInitialSection), 80);
  }

  // Intercept navigation clicks to keep URLs completely pure
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-scroll], a[data-page], a[href^='#']");
    if (!link) return;

    const targetPage = link.getAttribute("data-page");
    let targetScroll = link.getAttribute("data-scroll") || "";
    const rawHref = link.getAttribute("href") || "";

    if (!targetScroll && rawHref.startsWith("#") && rawHref.length > 1) {
      targetScroll = rawHref.slice(1);
    }

    // Navigating to another page cleanly
    if (targetPage && targetPage !== currentPageName) {
      e.preventDefault();
      try {
        if (targetScroll) {
          window.sessionStorage.setItem("healers_pending_scroll", targetScroll);
        } else {
          window.sessionStorage.removeItem("healers_pending_scroll");
        }
      } catch (_) {}

      if (targetPage === "privacy-policy") {
        window.location.href = isFileProtocol ? "./privacy-policy.html" : "./privacy-policy";
      } else {
        window.location.href = isFileProtocol ? "./index.html" : "./";
      }
      return;
    }

    // Same-page smooth scroll without changing URL hash
    if (targetScroll || targetPage === currentPageName) {
      e.preventDefault();
      scrollToSection(targetScroll);
    }
  });

  /* ========================================================================
     2. NAVBAR, MOBILE MENU, ROLE TABS, FAQ & POLICY TOC
     ======================================================================== */
  const navbar = document.querySelector(".navbar");
  if (navbar) {
    const onScroll = () => {
      navbar.classList.toggle("scrolled", window.scrollY > 12);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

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

  // FAQ Category Filter Pills
  const faqFilterPills = document.querySelectorAll(".faq-filter-pill");
  const faqItems = document.querySelectorAll(".faq-list .faq-item");
  if (faqFilterPills.length && faqItems.length) {
    faqFilterPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        const cat = pill.getAttribute("data-faq-cat") || "all";
        faqFilterPills.forEach((p) => p.classList.toggle("active", p === pill));
        let firstVisible = null;
        faqItems.forEach((item) => {
          const match = cat === "all" || item.getAttribute("data-cat") === cat;
          item.hidden = !match;
          if (match && !firstVisible) firstVisible = item;
          if (!match) {
            item.classList.remove("open");
            const btn = item.querySelector(".faq-trigger");
            if (btn) btn.setAttribute("aria-expanded", "false");
          }
        });
        const anyOpenVisible = Array.from(faqItems).some(
          (i) => !i.hidden && i.classList.contains("open")
        );
        if (!anyOpenVisible && firstVisible) {
          firstVisible.classList.add("open");
          const btn = firstVisible.querySelector(".faq-trigger");
          if (btn) btn.setAttribute("aria-expanded", "true");
        }
      });
    });
  }

  const tocLinks = document.querySelectorAll(".policy-toc a");
  const policySections = document.querySelectorAll(".policy-section[id]");
  if (tocLinks.length && policySections.length && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("id");
            tocLinks.forEach((a) => {
              a.classList.toggle("active", a.getAttribute("data-scroll") === id);
            });
          }
        });
      },
      { rootMargin: "-20% 0px -65% 0px" }
    );
    policySections.forEach((sec) => observer.observe(sec));
  }

  const printBtn = document.getElementById("print-policy-btn");
  if (printBtn) {
    printBtn.addEventListener("click", () => window.print());
  }

  /* ========================================================================
     3. LIVE CONSULTATION BOOKING FORM (Dr. Ishrat Khan · 15-min Slots · Fee · Swal)
     ======================================================================== */
  const inquiryForm = document.getElementById("consultation-form");
  if (inquiryForm) {
    const fullNameInput = document.getElementById("fullName");
    const phoneInput = document.getElementById("phone");
    const emailInput = document.getElementById("email");
    const deptSelect = document.getElementById("department");
    const schedulePanel = document.getElementById("consultation-schedule-panel");
    const therapistNameEl = document.getElementById("booking-therapist-name");
    const dateInput = document.getElementById("bookingDate");
    const calTriggerBtn = document.getElementById("calendar-trigger-btn");
    const calTriggerLabel = document.getElementById("calendar-trigger-label");
    const calPopover = document.getElementById("custom-calendar-popover");
    const calMonthLabel = document.getElementById("cal-month-label");
    const calPrevBtn = document.getElementById("cal-prev-btn");
    const calNextBtn = document.getElementById("cal-next-btn");
    const calDaysGrid = document.getElementById("cal-days-grid");
    const calTodayBtn = document.getElementById("cal-today-btn");
    const calTomorrowBtn = document.getElementById("cal-tomorrow-btn");
    const durationSelect = document.getElementById("sessionMinutes");
    const slotsWrapper = document.getElementById("slots-wrapper");
    const slotsMetaEl = document.getElementById("slots-meta");
    const slotsGrid = document.getElementById("slots-grid");
    const feeCard = document.getElementById("fee-summary-card");
    const feeSlotEl = document.getElementById("fee-summary-slot");
    const feeSourceEl = document.getElementById("fee-summary-source");
    const feeAmountEl = document.getElementById("fee-summary-amount");
    const notesInput = document.getElementById("notes");
    const captchaImg = document.getElementById("captcha-image");
    const refreshCaptchaBtn = document.getElementById("refresh-captcha-btn");
    const captchaInput = document.getElementById("captchaAnswer");
    const submitBtn = document.getElementById("book-submit-btn");
    const isValidEmail = (val = "") => {
      const s = String(val).trim().toLowerCase();
      if (!s || s.includes("..")) return false;
      return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/.test(s);
    };
    const isValidPkPhone = (val = "") => /^(03\d{9}|\+923\d{9})$/.test(String(val).trim());
    phoneInput?.addEventListener("input", () => {
      let v = phoneInput.value.replace(/[^\d+]/g, "");
      if (v.includes("+")) {
        v = (v.startsWith("+") ? "+" : "") + v.replace(/\+/g, "");
      }
      if (v.startsWith("+92")) {
        v = v.slice(0, 13);
      } else if (v.startsWith("03")) {
        v = v.slice(0, 11);
      } else if (v.startsWith("+")) {
        v = v.slice(0, 13);
      } else {
        v = v.slice(0, 11);
      }
      phoneInput.value = v;
    });

    const nowRef = new Date();
    const todayKeyStr = getLocalTodayKey();
    let calViewYear = nowRef.getFullYear();
    let calViewMonth = nowRef.getMonth();

    const formatYMD = (y, m, d) =>
      `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

    const positionCalendar = () => {
      if (!calPopover || !calTriggerBtn || calPopover.hidden) return;
      const triggerRect = calTriggerBtn.getBoundingClientRect();
      const popHeight = calPopover.offsetHeight || 330;
      const navbarHeight = document.querySelector(".navbar")?.offsetHeight || 80;
      const spaceBelow = window.innerHeight - triggerRect.bottom;
      const spaceAbove = triggerRect.top - navbarHeight;
    
      const openUp = spaceBelow < popHeight + 16 && spaceAbove > spaceBelow;
      calPopover.classList.toggle("open-up", openUp);
    };
    
    const closeCalendar = () => {
      if (calPopover) {
        calPopover.hidden = true;
        calPopover.classList.remove("open-up");
      }
      if (calTriggerBtn) calTriggerBtn.setAttribute("aria-expanded", "false");
    };
    
    const setSelectedDate = (ymd) => {
      if (!dateInput) return;
      dateInput.value = ymd || "";
      if (calTriggerLabel) {
        if (ymd) {
          calTriggerLabel.textContent = formatReadableDate(ymd);
          calTriggerLabel.classList.remove("calendar-trigger-placeholder");
        } else {
          calTriggerLabel.textContent = "Choose date";
          calTriggerLabel.classList.add("calendar-trigger-placeholder");
        }
      }
      renderCalendar();
      closeCalendar();
      if (ymd && durationSelect?.value) {
        loadAvailableSlots({ focusSlots: true });
      } else {
        resetSlotSelection();
        if (slotsWrapper) slotsWrapper.hidden = true;
      }
    };
    
    calTriggerBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!calPopover) return;
      const willOpen = calPopover.hidden;
      calPopover.hidden = !willOpen;
      calTriggerBtn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) {
        renderCalendar();
        positionCalendar();
        calPopover.setAttribute("tabindex", "-1");
        calPopover.focus({ preventScroll: true });
        calPopover.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } else {
        calPopover.classList.remove("open-up");
      }
    });
    
    window.addEventListener("resize", positionCalendar);

    const renderCalendar = () => {
      if (!calDaysGrid || !calMonthLabel) return;
      const monthTitle = new Date(calViewYear, calViewMonth, 1).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
      calMonthLabel.textContent = monthTitle;

      const isCurrentMonth =
        calViewYear === nowRef.getFullYear() && calViewMonth === nowRef.getMonth();
      if (calPrevBtn) calPrevBtn.disabled = isCurrentMonth;

      const firstOfMonth = new Date(calViewYear, calViewMonth, 1);
      const jsDow = firstOfMonth.getDay(); // 0=Sun..6=Sat
      const leadingBlanks = jsDow === 0 ? 6 : jsDow - 1; // Mon-first grid
      const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();

      calDaysGrid.innerHTML = "";
      for (let i = 0; i < leadingBlanks; i += 1) {
        const blank = document.createElement("span");
        blank.className = "cal-day-blank";
        calDaysGrid.appendChild(blank);
      }

      const activeDateVal = dateInput?.value || "";
      for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
        const ymd = formatYMD(calViewYear, calViewMonth, dayNum);
        const isPast = ymd < todayKeyStr;
        const isToday = ymd === todayKeyStr;
        const isSelected = ymd === activeDateVal;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cal-day";
        if (isPast) btn.classList.add("disabled");
        if (isToday) btn.classList.add("today");
        if (isSelected) btn.classList.add("selected");
        btn.disabled = isPast;
        btn.textContent = String(dayNum);
        btn.setAttribute("aria-label", formatReadableDate(ymd));
        if (!isPast) {
          btn.addEventListener("click", () => setSelectedDate(ymd));
        }
        calDaysGrid.appendChild(btn);
      }
    };

    calPrevBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isCurrentMonth =
        calViewYear === nowRef.getFullYear() && calViewMonth === nowRef.getMonth();
      if (isCurrentMonth) return;
      calViewMonth -= 1;
      if (calViewMonth < 0) {
        calViewMonth = 11;
        calViewYear -= 1;
      }
      renderCalendar();
    });

    calNextBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      calViewMonth += 1;
      if (calViewMonth > 11) {
        calViewMonth = 0;
        calViewYear += 1;
      }
      renderCalendar();
    });

    calTodayBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      calViewYear = nowRef.getFullYear();
      calViewMonth = nowRef.getMonth();
      setSelectedDate(todayKeyStr);
    });

    calTomorrowBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const tmr = new Date(nowRef.getFullYear(), nowRef.getMonth(), nowRef.getDate() + 1);
      calViewYear = tmr.getFullYear();
      calViewMonth = tmr.getMonth();
      setSelectedDate(formatYMD(tmr.getFullYear(), tmr.getMonth(), tmr.getDate()));
    });

    document.addEventListener("click", (e) => {
      if (
        calPopover &&
        !calPopover.hidden &&
        !calPopover.contains(e.target) &&
        !calTriggerBtn?.contains(e.target)
      ) {
        closeCalendar();
      }
    });

    renderCalendar();

    let slotFetchSeq = 0;
    let selectedSlot = null;
    let loadedTherapist = null;
    let loadedFeeSource = "clinic";
    let captchaToken = "";
    let loadingCaptcha = false;
    let submitting = false;

    const loadCaptcha = async () => {
      if (loadingCaptcha) return;
      loadingCaptcha = true;
      if (refreshCaptchaBtn) refreshCaptchaBtn.disabled = true;
      try {
        const res = await fetch(`${API_BASE_URL}/public/consultation/captcha`);
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.success && json?.data?.captchaToken) {
          captchaToken = json.data.captchaToken;
          if (captchaImg) {
            captchaImg.src = json.data.image || "";
          }
          if (captchaInput) captchaInput.value = "";
        }
      } catch (_) {
        captchaToken = "";
      } finally {
        loadingCaptcha = false;
        if (refreshCaptchaBtn) refreshCaptchaBtn.disabled = false;
      }
    };

    refreshCaptchaBtn?.addEventListener("click", () => {
      loadCaptcha();
      captchaInput?.focus();
    });

    loadCaptcha();

    const resetSlotSelection = () => {
      selectedSlot = null;
      if (feeCard) feeCard.hidden = true;
      if (slotsGrid) {
        slotsGrid.querySelectorAll(".slot-pill.selected").forEach((el) => {
          el.classList.remove("selected");
          el.setAttribute("aria-checked", "false");
        });
      }
    };

    const renderSlotsMessage = (msg, isError = false) => {
      if (!slotsGrid) return;
      slotsGrid.innerHTML = `<div class="slots-empty ${isError ? "is-error" : ""}">${escapeHtml(msg)}</div>`;
    };

    const loadAvailableSlots = async ({ silentAlert = false, focusSlots = false } = {}) => {
      const selectedDate = dateInput?.value || "";
      const selectedMinutes = Number(durationSelect?.value || 0);
      const selectedDept = deptSelect?.value || "";
    
      resetSlotSelection();
    
      if (!selectedDept || !selectedDate || !selectedMinutes) {
        if (slotsWrapper) slotsWrapper.hidden = true;
        return;
      }
    
      const seq = ++slotFetchSeq;
      if (slotsWrapper) {
        slotsWrapper.hidden = false;
        if (focusSlots) {
          slotsWrapper.setAttribute("tabindex", "-1");
          slotsWrapper.scrollIntoView({ behavior: "smooth", block: "nearest" });
          slotsWrapper.focus({ preventScroll: true });
        }
      }
      if (slotsMetaEl) slotsMetaEl.textContent = "Checking availability...";
      if (slotsGrid) {
        slotsGrid.innerHTML = `<div class="slots-loading">Loading available time slots...</div>`;
      }
    
      const typedEmail = (emailInput?.value || "").trim().toLowerCase();
    
      try {
        const res = await fetch(`${API_BASE_URL}/public/consultation/slots`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: selectedDate,
            sessionMinutes: selectedMinutes,
            gapMinutes: 15,
            specialty: selectedDept,
            email: isValidEmail(typedEmail) ? typedEmail : "",
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (seq !== slotFetchSeq) return;

        if (!res.ok || !json?.success) {
          const msg = json?.message || "Could not load available slots for this date.";
          if (slotsMetaEl) slotsMetaEl.textContent = "";
          renderSlotsMessage(msg, true);
          if (!silentAlert) {
            showAlert({ icon: "warning", title: "Slots Unavailable", text: msg });
          }
          return;
        }

        const payload = json.data || {};
        loadedTherapist = payload.therapist || null;
        loadedFeeSource = payload.feeSource || "clinic";

        // if (therapistNameEl && loadedTherapist?.name) {
        //   therapistNameEl.textContent = `${loadedTherapist.name} · ${loadedTherapist.specialty || "General Therapy"}`;
        // }
        if (therapistNameEl) {
          therapistNameEl.textContent = `${loadedTherapist?.name || "Dr Ishrat Khan"} · ${deptSelect.value}`;
        }

        const day = Array.isArray(payload.days) ? payload.days[0] : null;
        const slots = Array.isArray(day?.slots) ? day.slots : [];

        if (!slots.length) {
          const reason =
            day?.reason ||
            day?.error ||
            "No available time slots on this date. Please try another day.";
          if (slotsMetaEl) slotsMetaEl.textContent = "0 slots available";
          renderSlotsMessage(reason, false);
          if (!silentAlert) {
            showAlert({ icon: "info", title: "No Slots Available", text: reason });
          }
          return;
        }

        if (slotsMetaEl) {
          slotsMetaEl.textContent = `${slots.length} slot${slots.length === 1 ? "" : "s"} available`;
        }

        slotsGrid.innerHTML = "";
        slots.forEach((slot) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "slot-pill";
          btn.setAttribute("role", "radio");
          btn.setAttribute("aria-checked", "false");
          btn.textContent = slot.label || `${slot.startTime} - ${slot.endTime}`;

          btn.addEventListener("click", () => {
            slotsGrid.querySelectorAll(".slot-pill.selected").forEach((el) => {
              el.classList.remove("selected");
              el.setAttribute("aria-checked", "false");
            });
            btn.classList.add("selected");
            btn.setAttribute("aria-checked", "true");

            const slotFee = slot.fee ?? payload.fee ?? 0;
            selectedSlot = {
              date: selectedDate,
              startTime: slot.startTime,
              endTime: slot.endTime,
              label: slot.label || `${slot.startTime} - ${slot.endTime}`,
              sessionMinutes: selectedMinutes,
              fee: Number(slotFee),
            };

            if (feeSlotEl) {
              feeSlotEl.textContent = `${formatReadableDate(selectedDate)} · ${selectedSlot.label} (${selectedMinutes} min)`;
            }
            if (feeSourceEl) {
              const docName = loadedTherapist?.name || "Dr Ishrat Khan";
              const rateLabel = loadedFeeSource === "therapist" ? "Therapist Rate" : "Clinic Rate";
              feeSourceEl.textContent = `${docName} • ${rateLabel}`;
            }
            if (feeAmountEl) {
              feeAmountEl.textContent = formatPKR(selectedSlot.fee);
            }
            if (feeCard) {
              feeCard.hidden = false;
            }
          });

          slotsGrid.appendChild(btn);
        });
      } catch (err) {
        if (seq !== slotFetchSeq) return;
        const msg = "Unable to connect to the booking server. Please check your internet connection and try again.";
        if (slotsMetaEl) slotsMetaEl.textContent = "";
        renderSlotsMessage(msg, true);
        if (!silentAlert) {
          showAlert({ icon: "error", title: "Connection Error", text: msg });
        }
      }
    };

    deptSelect?.addEventListener("change", () => {
      const selectedTherapy = deptSelect.value;
    
      if (therapistNameEl) {
        therapistNameEl.textContent =
          `Dr Ishrat Khan · ${selectedTherapy}`;
      }
    
      const hasDept = Boolean(selectedTherapy);
    
      if (schedulePanel) schedulePanel.hidden = !hasDept;
    
      if (hasDept && dateInput?.value && durationSelect?.value) {
        loadAvailableSlots({ silentAlert: true });
      }
    });

    dateInput?.addEventListener("change", () => {
      if (dateInput.value && durationSelect?.value) {
        loadAvailableSlots();
      } else {
        resetSlotSelection();
        if (slotsWrapper) slotsWrapper.hidden = true;
      }
    });

    durationSelect?.addEventListener("change", () => {
      if (dateInput?.value && durationSelect.value) {
        loadAvailableSlots({ focusSlots: true });
      } else {
        resetSlotSelection();
        if (slotsWrapper) slotsWrapper.hidden = true;
      }
    });

    // If user updates email after slots are shown, quietly re-check child conflicts
    let emailTimer = null;
    emailInput?.addEventListener("input", () => {
      clearTimeout(emailTimer);
      emailTimer = setTimeout(() => {
        if (deptSelect?.value && dateInput?.value && durationSelect?.value) {
          loadAvailableSlots({ silentAlert: true });
        }
      }, 600);
    });

    inquiryForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (submitting) return;

      const fullName = (fullNameInput?.value || "").trim();
      const phone = (phoneInput?.value || "").trim();
      const email = (emailInput?.value || "").trim().toLowerCase();
      const primaryTherapy = deptSelect?.value || "";
      const notes = (notesInput?.value || "").trim();

      if (!fullName || fullName.length < 2) {
        showAlert({ icon: "warning", title: "Full Name Required", text: "Please enter your full name." });
        fullNameInput?.focus();
        return;
      }
      if (!isValidPkPhone(phone)) {
        await showAlert({
          icon: "warning",
          title: "Valid Phone Required",
          text: "Enter 11 digits starting with 03 (e.g. 03001234567) or 13 characters starting with +92 (e.g. +923001234567).",
        });
        phoneInput?.focus();
        return;
      }
      if (!isValidEmail(email)) {
        await showAlert({
          icon: "warning",
          title: "Valid Email Required",
          text: "Please enter a valid email address (e.g. name@example.com).",
        });
        emailInput?.focus();
        return;
      }
      if (!primaryTherapy) {
        showAlert({
          icon: "warning",
          title: "Primary Therapy Required",
          text: "Please select your primary therapy interest.",
        });
        deptSelect?.focus();
        return;
      }
      if (!dateInput?.value) {
        showAlert({ icon: "warning", title: "Select Date", text: "Please select a consultation date." });
        dateInput?.focus();
        return;
      }
      if (!durationSelect?.value) {
        showAlert({ icon: "warning", title: "Select Session Duration", text: "Please select a session time duration." });
        durationSelect?.focus();
        return;
      }
      if (!selectedSlot) {
        showAlert({ icon: "warning", title: "Select Time Slot", text: "Please choose an available time slot to continue." });
        return;
      }

      const captchaAnswer = (captchaInput?.value || "").trim();
      if (!captchaToken) {
        await loadCaptcha();
        showAlert({
          icon: "warning",
          title: "Security Code Required",
          text: "Please enter the security verification code shown before booking.",
        });
        captchaInput?.focus();
        return;
      }
      if (!captchaAnswer) {
        showAlert({
          icon: "warning",
          title: "CAPTCHA Required",
          text: "Please enter the 5-character security verification code before proceeding.",
        });
        captchaInput?.focus();
        return;
      }

      submitting = true;
      const originalBtnText = submitBtn ? submitBtn.textContent : "Book Consultation";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Booking Consultation...";
      }

      try {
        const res = await fetch(`${API_BASE_URL}/public/consultation/book`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName,
            phone,
            email,
            primaryTherapy,
            notes,
            therapistId: loadedTherapist?.therapistId || null,
            captchaToken,
            captchaAnswer,
            sessions: [
              {
                date: selectedSlot.date,
                startTime: selectedSlot.startTime,
                endTime: selectedSlot.endTime,
                sessionMinutes: selectedSlot.sessionMinutes,
              },
            ],
          }),
        });

        const json = await res.json().catch(() => ({}));

        if (!res.ok || !json?.success) {
          const isCaptchaErr = json?.code === "INVALID_CAPTCHA";
          const isEmailNotAllowed = json?.code === "EMAIL_NOT_ALLOWED";
          const isSlotConflict = json?.code === "SLOT_CONFLICT" || res.status === 409;
          const errMsg = json?.message || "Unable to book this consultation slot. Please try another slot.";
          await showAlert({
            icon: isSlotConflict || isCaptchaErr || isEmailNotAllowed ? "warning" : "error",
            title: isCaptchaErr
              ? "Invalid Security Code"
              : isEmailNotAllowed
                ? "Unable to Use This Email"
                : isSlotConflict
                  ? "Slot Conflict"
                  : "Booking Failed",
            text: errMsg,
          });
          if (isCaptchaErr) {
            await loadCaptcha();
            captchaInput?.focus();
          } else if (isEmailNotAllowed) {
            emailInput?.focus();
          } else if (isSlotConflict) {
            loadAvailableSlots({ silentAlert: true });
          }
          return;
        }

        const bookingData = json.data || {};
        const firstBooking = bookingData.bookings?.[0] || selectedSlot;
        const therapistDisplay = bookingData.therapist?.name || loadedTherapist?.name || "Dr Ishrat Khan";
        const feeText = formatPKR(bookingData.totalFee ?? selectedSlot.fee);
        const accountNote = bookingData.isNewAccount
          ? `<p style="margin:10px 0 0;font-size:0.86rem;color:#065F46;background:#ECFDF5;padding:10px 12px;border-radius:8px;">A new child account has been created for <strong>${escapeHtml(email)}</strong> and your login details + booking confirmation have been emailed to you.</p>`
          : `<p style="margin:10px 0 0;font-size:0.86rem;color:#0369A1;background:#EFF6FF;padding:10px 12px;border-radius:8px;">Your session has been added to your existing account (<strong>${escapeHtml(email)}</strong>) and a confirmation email has been sent.</p>`;

        await showAlert({
          icon: "success",
          title: "Consultation Booked!",
          html: `
            <div style="text-align:left;font-size:0.92rem;line-height:1.6;color:#334155;">
              <p style="margin:0 0 6px;"><strong>Name:</strong> ${escapeHtml(fullName)}</p>
              <p style="margin:0 0 6px;"><strong>Specialist:</strong> ${escapeHtml(therapistDisplay)}</p>
              <p style="margin:0 0 6px;"><strong>Therapy Interest:</strong> ${escapeHtml(primaryTherapy)}</p>
              <p style="margin:0 0 6px;"><strong>Date:</strong> ${escapeHtml(formatReadableDate(firstBooking.date))}</p>
              <p style="margin:0 0 6px;"><strong>Time:</strong> ${escapeHtml(firstBooking.label || `${firstBooking.startTime} - ${firstBooking.endTime}`)}</p>
              <p style="margin:0 0 6px;"><strong>Consultation Fee:</strong> <span style="color:#005086;font-weight:700;">${escapeHtml(feeText)}</span></p>
              ${accountNote}
            </div>
          `,
        });

        inquiryForm.reset();
        if (dateInput) dateInput.value = "";
        if (calTriggerLabel) {
          calTriggerLabel.textContent = "Choose date";
          calTriggerLabel.classList.add("calendar-trigger-placeholder");
        }
        calViewYear = nowRef.getFullYear();
        calViewMonth = nowRef.getMonth();
        renderCalendar();
        closeCalendar();
        resetSlotSelection();
        if (schedulePanel) schedulePanel.hidden = true;
        if (slotsWrapper) slotsWrapper.hidden = true;
        loadCaptcha();
        // Return smoothly to original consultation form position
        const contactSection = document.getElementById("contact");
        if (contactSection) {
          contactSection.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } catch (err) {
        await showAlert({
          icon: "error",
          title: "Network Error",
          text: "Unable to reach the booking server right now. Please try again in a moment.",
        });
      } finally {
        submitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalBtnText;
        }
      }
    });
  }

  /* ========================================================================
     4. PARENT REVIEWS CAROUSEL
     ======================================================================== */
  const reviewTrack = document.querySelector(".reviews-track");
  if (reviewTrack) {
    const prevBtn = document.querySelector(".review-arrow[data-dir='-1']");
    const nextBtn = document.querySelector(".review-arrow[data-dir='1']");
    const dotsWrap = document.querySelector(".reviews-dots");
    const cards = reviewTrack.querySelectorAll(".review-card");

    const getGap = () => parseFloat(getComputedStyle(reviewTrack).columnGap) || 0;
    const pageWidth = () => reviewTrack.clientWidth + getGap();
    const pageCount = () => Math.max(1, Math.ceil((reviewTrack.scrollWidth + getGap() - 4) / pageWidth()));
    const maxScroll = () => reviewTrack.scrollWidth - reviewTrack.clientWidth;

    const update = () => {
      const x = reviewTrack.scrollLeft;
      const atEnd = x >= maxScroll() - 4;
      const total = pageCount();
      const active = atEnd ? total - 1 : Math.min(total - 1, Math.round(x / pageWidth()));
      dotsWrap.querySelectorAll(".review-dot").forEach((d, i) => d.classList.toggle("active", i === active));
      prevBtn.disabled = x <= 4;
      nextBtn.disabled = atEnd;
    };

    const buildDots = () => {
      const total = pageCount();
      dotsWrap.innerHTML = "";
      for (let i = 0; i < total; i++) {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "review-dot";
        dot.setAttribute("aria-label", `Go to reviews page ${i + 1}`);
        dot.addEventListener("click", () => {
          reviewTrack.scrollTo({ left: Math.min(i * pageWidth(), maxScroll()) });
        });
        dotsWrap.appendChild(dot);
      }
      update();
    };

    prevBtn.addEventListener("click", () => reviewTrack.scrollBy({ left: -pageWidth() }));
    nextBtn.addEventListener("click", () => reviewTrack.scrollBy({ left: pageWidth() }));
    reviewTrack.addEventListener("scroll", update, { passive: true });
    reviewTrack.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") reviewTrack.scrollBy({ left: pageWidth() });
      if (e.key === "ArrowLeft") reviewTrack.scrollBy({ left: -pageWidth() });
    });
    window.addEventListener("resize", buildDots);
    if (cards.length) buildDots();

    const AUTO_MS = 2000;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slider = reviewTrack.closest(".reviews-slider");
    let autoTimer = null;

    const autoNext = () => {
      if (reviewTrack.scrollLeft >= maxScroll() - 4) {
        reviewTrack.scrollTo({ left: 0 });
      } else {
        const oneCard = cards[0].offsetWidth + getGap();
        reviewTrack.scrollBy({ left: oneCard });
      }
    };
    const stopAuto = () => {
      clearInterval(autoTimer);
      autoTimer = null;
    };
    const startAuto = () => {
      if (reduceMotion) return;
      stopAuto();
      autoTimer = setInterval(autoNext, AUTO_MS);
    };

    slider.addEventListener("mouseenter", stopAuto);
    slider.addEventListener("mouseleave", startAuto);
    slider.addEventListener("focusin", stopAuto);
    slider.addEventListener("focusout", startAuto);
    slider.addEventListener("touchstart", stopAuto, { passive: true });
    slider.addEventListener("touchend", () => setTimeout(startAuto, 3000), { passive: true });
    document.addEventListener("visibilitychange", () => (document.hidden ? stopAuto() : startAuto()));

    startAuto();
  }
});
