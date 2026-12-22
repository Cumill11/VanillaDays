import { actions } from "astro:actions";
import { actionErrorMessage } from "../lib/actionErrors";
import { splitNotes } from "../lib/entryNotes";

function initYearSelects() {
  document.querySelectorAll("[data-year-select]").forEach((select) => {
    select.addEventListener("change", () => {
      const url = new URL(window.location.href);
      url.searchParams.set("year", select.value);
      window.location.assign(url.toString());
    });
  });
}

function initConfirmForms() {
  document.querySelectorAll("[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });
}

function initAutoSubmit() {
  document.querySelectorAll("[data-auto-submit]").forEach((field) => {
    field.addEventListener("change", () => field.form?.submit());
  });
}

function initPrint() {
  document.querySelectorAll("[data-print]").forEach((button) => {
    button.addEventListener("click", () => window.print());
  });
}

function initOvertimeToggle() {
  document.querySelectorAll("[data-overtime-card]").forEach((card) => {
    const wrap = card.querySelector("[data-overtime-form-wrap]");
    const typeInput = card.querySelector("[data-overtime-type]");
    const modeButtons = card.querySelectorAll("[data-overtime-mode]");
    modeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const selected = typeInput.value === button.dataset.overtimeMode;
        typeInput.value = selected ? "" : button.dataset.overtimeMode;
        wrap.hidden = selected;
        modeButtons.forEach((other) => {
          const active = other.dataset.overtimeMode === typeInput.value;
          other.classList.toggle("active", active);
          other.setAttribute("aria-pressed", String(active));
        });
      });
    });
  });
  document.querySelectorAll("[data-today]").forEach((input) => {
    // sv-SE daje YYYY-MM-DD w strefie przeglądarki (toISOString byłoby w UTC).
    if (!input.value) input.value = new Date().toLocaleDateString("sv-SE");
  });
}

function initEntryModal() {
  const modal = document.querySelector("[data-entry-modal]");
  const form = document.querySelector("[data-entry-form]");
  if (!modal || !form) return;

  const title = modal.querySelector("[data-entry-modal-title]");
  const idInput = form.querySelector("[data-entry-id]");
  const typeInput = form.querySelector("[data-entry-type-input]");
  const dateInput = form.querySelector("[data-entry-date]");
  const notesInput = form.querySelector("[data-entry-notes]");
  const errorBox = form.querySelector("[data-entry-form-error]");
  const submit = form.querySelector("[data-entry-submit]");
  const submitLabel = form.querySelector("[data-entry-submit-label]");
  const spinner = form.querySelector("[data-entry-spinner]");
  const deleteButton = form.querySelector("[data-entry-delete]");
  let currentEntry = null;

  function setType(type) {
    typeInput.value = type;
    form.querySelectorAll("[data-entry-type-button]").forEach((button) => {
      const active = button.dataset.entryType === type;
      button.classList.toggle("active", active);
      if (active) notesInput.placeholder = button.dataset.placeholder || "";
    });
    form.querySelectorAll("[data-entry-extra]").forEach((field) => {
      field.hidden = field.dataset.entryExtra !== type;
    });
  }

  function closeModal() {
    modal.hidden = true;
  }

  function openModal(entry, prefillDate = "") {
    currentEntry = entry;
    form.reset();
    errorBox.hidden = true;
    errorBox.textContent = "";
    idInput.value = entry?.id || "";
    title.textContent = entry?.id ? "Edytuj wpis" : "Dodaj wpis";
    submitLabel.textContent = entry?.id ? "Zapisz" : "Dodaj";
    dateInput.value = entry?.date ? String(entry.date).substring(0, 10) : prefillDate;
    const type = entry?.type || "vacation";
    const { detail, notes } = splitNotes(type, entry?.notes || "");
    notesInput.value = notes;
    const detailInput = form.querySelector(`[data-entry-detail="${type}"]`);
    if (detailInput) detailInput.value = detail;
    setType(type);
    deleteButton.hidden = !entry?.id;
    modal.hidden = false;
    dateInput.focus();
  }

  window.addEventListener("open-add", (event) => openModal(null, event.detail?.date || ""));
  window.addEventListener("open-edit", (event) => openModal(event.detail));

  form.querySelectorAll("[data-entry-type-button]").forEach((button) => {
    button.addEventListener("click", () => setType(button.dataset.entryType));
  });
  modal.querySelectorAll("[data-close-entry-modal]").forEach((button) => {
    button.addEventListener("click", closeModal);
  });
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) closeModal();
  });

  async function runAction(call, button) {
    button.disabled = true;
    errorBox.hidden = true;
    try {
      const { error } = await call();
      if (!error) {
        window.location.reload();
        return;
      }
      errorBox.textContent = actionErrorMessage(error);
    } catch {
      errorBox.textContent = "Brak połączenia. Spróbuj ponownie.";
    }
    errorBox.hidden = false;
    button.disabled = false;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    spinner.hidden = false;
    await runAction(() => actions.saveEntry(new FormData(form)), submit);
    spinner.hidden = true;
  });

  deleteButton.addEventListener("click", async () => {
    const date = String(currentEntry.date).substring(0, 10);
    if (!window.confirm(`Usunąć wpis z dnia ${date}?`)) return;
    const data = new FormData();
    data.set("id", currentEntry.id);
    await runAction(() => actions.deleteEntry(data), deleteButton);
  });
}

function initEntryTriggers() {
  document.querySelectorAll("[data-add-entry]").forEach((day) => {
    day.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      window.dispatchEvent(new CustomEvent("open-add", { detail: { date: day.dataset.date } }));
    });
  });
  document.querySelectorAll("[data-edit-entry]").forEach((button) => {
    button.addEventListener("click", () => {
      window.dispatchEvent(
        new CustomEvent("open-edit", { detail: JSON.parse(button.dataset.editEntry) }),
      );
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initEntryModal();
  initEntryTriggers();
  initYearSelects();
  initConfirmForms();
  initAutoSubmit();
  initPrint();
  initOvertimeToggle();
});
