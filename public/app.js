// StudyTrack Frontend Logic (Vanilla JS + Fetch API + Chart.js)

const API = {
  transactions: "/api/transactions",
  summary: "/api/summary",
  budget: "/api/budget",
};

// State
let allTransactions = [];
let expenseChartInstance = null;
let toastTimer = null;

// DOM Elements
const kpiBudgetEl = document.getElementById("kpi-budget");
const kpiSpentEl = document.getElementById("kpi-spent");
const kpiIncomeNoteEl = document.getElementById("kpi-income-note");
const kpiBalanceEl = document.getElementById("kpi-balance");
const kpiCountEl = document.getElementById("kpi-count");

const txForm = document.getElementById("transaction-form");
const formHeading = document.getElementById("form-heading");
const formModeBadge = document.getElementById("form-mode-badge");
const txIdInput = document.getElementById("tx-id");
const txTitleInput = document.getElementById("tx-title");
const txAmountInput = document.getElementById("tx-amount");
const txTypeInput = document.getElementById("tx-type");
const txCategoryInput = document.getElementById("tx-category");
const txDateInput = document.getElementById("tx-date");
const submitTxBtn = document.getElementById("submit-tx-btn");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

const searchInput = document.getElementById("search-input");
const categoryFilter = document.getElementById("category-filter");
const transactionsTbody = document.getElementById("transactions-tbody");

const chartCanvas = document.getElementById("expense-chart");
const chartEmptyState = document.getElementById("chart-empty-state");

const budgetModal = document.getElementById("budget-modal");
const budgetForm = document.getElementById("budget-form");
const budgetInput = document.getElementById("budget-input");
const openBudgetModalBtn = document.getElementById("open-budget-modal-btn");
const closeBudgetModalBtn = document.getElementById("close-budget-modal-btn");
const cancelBudgetBtn = document.getElementById("cancel-budget-btn");

const toastEl = document.getElementById("toast");

// Category badge color map
const CATEGORY_COLORS = {
  Food: "bg-orange-100 text-orange-800",
  Travel: "bg-sky-100 text-sky-800",
  Hostel: "bg-purple-100 text-purple-800",
  Study: "bg-indigo-100 text-indigo-800",
  Entertainment: "bg-pink-100 text-pink-800",
  Allowance: "bg-emerald-100 text-emerald-800",
  Other: "bg-slate-100 text-slate-800",
};

const CHART_PALETTE = [
  "#6366f1",
  "#f97316",
  "#0ea5e9",
  "#a855f7",
  "#ec4899",
  "#10b981",
  "#64748b",
];

function formatINR(value) {
  const num = Number(value) || 0;
  return `₹${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTodayISO() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().split("T")[0];
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function showToast(message, isError = false) {
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastEl.textContent = message;
  toastEl.className = `fixed top-5 right-5 z-50 max-w-sm rounded-lg px-4 py-3 text-sm font-medium text-white shadow-lg transition-all ${
    isError ? "bg-rose-600" : "bg-emerald-600"
  }`;
  toastEl.classList.remove("hidden");

  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, 3000);
}

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

async function loadSummary() {
  try {
    const summary = await fetchJSON(API.summary);

    kpiBudgetEl.textContent = formatINR(summary.monthly_budget);
    kpiSpentEl.textContent = formatINR(summary.total_expense);
    kpiIncomeNoteEl.textContent = `Income added: ${formatINR(summary.total_income)}`;
    kpiCountEl.textContent = String(summary.total_transactions);

    kpiBalanceEl.textContent = formatINR(summary.remaining_balance);
    if (summary.remaining_balance < 0) {
      kpiBalanceEl.classList.remove("text-emerald-600");
      kpiBalanceEl.classList.add("text-rose-600");
    } else {
      kpiBalanceEl.classList.remove("text-rose-600");
      kpiBalanceEl.classList.add("text-emerald-600");
    }

    // Pre-fill budget modal input with current value
    budgetInput.value = summary.monthly_budget;

    renderExpenseChart(summary.category_breakdown || {});
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadTransactions() {
  const params = new URLSearchParams();
  const search = searchInput.value.trim();
  const category = categoryFilter.value;

  if (search) params.set("search", search);
  if (category && category !== "All") params.set("category", category);

  const queryString = params.toString();
  const url = queryString ? `${API.transactions}?${queryString}` : API.transactions;

  try {
    allTransactions = await fetchJSON(url);
    renderTransactionsTable(allTransactions);
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderTransactionsTable(transactions) {
  if (!transactions.length) {
    transactionsTbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-6 py-10 text-center text-slate-400">
          No transactions match your criteria.
        </td>
      </tr>
    `;
    return;
  }

  transactionsTbody.innerHTML = transactions
    .map((tx) => {
      const badgeClass = CATEGORY_COLORS[tx.category] || CATEGORY_COLORS.Other;
      const isIncome = tx.type === "income";
      const typeBadge = isIncome
        ? '<span class="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">Income</span>'
        : '<span class="inline-flex items-center rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-medium text-rose-800">Expense</span>';
      const amountClass = isIncome ? "text-emerald-600" : "text-slate-900";
      const amountPrefix = isIncome ? "+" : "-";

      return `
        <tr class="hover:bg-slate-50 transition">
          <td class="px-6 py-3.5 whitespace-nowrap text-slate-600">${escapeHtml(tx.date)}</td>
          <td class="px-6 py-3.5 font-medium text-slate-900">${escapeHtml(tx.title)}</td>
          <td class="px-6 py-3.5 whitespace-nowrap">
            <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badgeClass}">
              ${escapeHtml(tx.category)}
            </span>
          </td>
          <td class="px-6 py-3.5 whitespace-nowrap">${typeBadge}</td>
          <td class="px-6 py-3.5 whitespace-nowrap text-right font-semibold ${amountClass}">
            ${amountPrefix}${formatINR(tx.amount)}
          </td>
          <td class="px-6 py-3.5 whitespace-nowrap text-right space-x-2">
            <button
              type="button"
              onclick="startEditTransaction(${tx.id})"
              class="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
            >
              Edit
            </button>
            <button
              type="button"
              onclick="deleteTransaction(${tx.id})"
              class="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 transition"
            >
              Delete
            </button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderExpenseChart(breakdown) {
  const labels = Object.keys(breakdown);
  const values = Object.values(breakdown);

  // Destroy existing Chart.js instance before re-rendering to avoid canvas overlap bugs
  if (expenseChartInstance) {
    expenseChartInstance.destroy();
    expenseChartInstance = null;
  }

  if (!labels.length) {
    chartCanvas.classList.add("hidden");
    chartEmptyState.classList.remove("hidden");
    return;
  }

  chartCanvas.classList.remove("hidden");
  chartEmptyState.classList.add("hidden");

  const ctx = chartCanvas.getContext("2d");
  expenseChartInstance = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: CHART_PALETTE.slice(0, labels.length),
          borderWidth: 2,
          borderColor: "#ffffff",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "62%",
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            padding: 16,
            usePointStyle: true,
            font: { size: 12 },
          },
        },
        tooltip: {
          callbacks: {
            label: (context) => {
              const label = context.label || "";
              const val = context.parsed || 0;
              return ` ${label}: ${formatINR(val)}`;
            },
          },
        },
      },
    },
  });
}

function resetTransactionForm() {
  txForm.reset();
  txIdInput.value = "";
  txDateInput.value = getTodayISO();
  formHeading.textContent = "Add Transaction";
  formModeBadge.classList.add("hidden");
  submitTxBtn.textContent = "Add Transaction";
  cancelEditBtn.classList.add("hidden");
}

window.startEditTransaction = function startEditTransaction(id) {
  const tx = allTransactions.find((item) => item.id === id);
  if (!tx) return;

  txIdInput.value = String(tx.id);
  txTitleInput.value = tx.title;
  txAmountInput.value = tx.amount;
  txTypeInput.value = tx.type;
  txCategoryInput.value = tx.category;
  txDateInput.value = tx.date;

  formHeading.textContent = "Edit Transaction";
  formModeBadge.classList.remove("hidden");
  submitTxBtn.textContent = "Update Transaction";
  cancelEditBtn.classList.remove("hidden");

  txTitleInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
};

window.deleteTransaction = async function deleteTransaction(id) {
  const tx = allTransactions.find((item) => item.id === id);
  const label = tx ? `"${tx.title}"` : "this transaction";
  if (!window.confirm(`Are you sure you want to delete ${label}?`)) {
    return;
  }

  try {
    await fetchJSON(`${API.transactions}/${id}`, { method: "DELETE" });
    if (txIdInput.value === String(id)) {
      resetTransactionForm();
    }
    showToast("Transaction deleted.");
    await Promise.all([loadTransactions(), loadSummary()]);
  } catch (err) {
    showToast(err.message, true);
  }
};

function openBudgetModal() {
  budgetModal.classList.remove("hidden");
  budgetModal.classList.add("flex");
  budgetInput.focus();
}

function closeBudgetModal() {
  budgetModal.classList.add("hidden");
  budgetModal.classList.remove("flex");
}

// Event Listeners
txForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const payload = {
    title: txTitleInput.value.trim(),
    amount: parseFloat(txAmountInput.value),
    type: txTypeInput.value,
    category: txCategoryInput.value,
    date: txDateInput.value,
  };

  const editId = txIdInput.value.trim();
  const isEdit = Boolean(editId);
  const url = isEdit ? `${API.transactions}/${editId}` : API.transactions;
  const method = isEdit ? "PUT" : "POST";

  try {
    await fetchJSON(url, {
      method,
      body: JSON.stringify(payload),
    });
    showToast(isEdit ? "Transaction updated." : "Transaction added.");
    resetTransactionForm();
    await Promise.all([loadTransactions(), loadSummary()]);
  } catch (err) {
    showToast(err.message, true);
  }
});

cancelEditBtn.addEventListener("click", resetTransactionForm);

searchInput.addEventListener("input", loadTransactions);
categoryFilter.addEventListener("change", loadTransactions);

openBudgetModalBtn.addEventListener("click", openBudgetModal);
closeBudgetModalBtn.addEventListener("click", closeBudgetModal);
cancelBudgetBtn.addEventListener("click", closeBudgetModal);

budgetModal.addEventListener("click", (event) => {
  if (event.target === budgetModal) {
    closeBudgetModal();
  }
});

budgetForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const monthlyBudget = parseFloat(budgetInput.value);

  try {
    await fetchJSON(API.budget, {
      method: "PUT",
      body: JSON.stringify({ monthly_budget: monthlyBudget }),
    });
    showToast("Monthly budget updated.");
    closeBudgetModal();
    await loadSummary();
  } catch (err) {
    showToast(err.message, true);
  }
});

// Initial Page Load
document.addEventListener("DOMContentLoaded", async () => {
  txDateInput.value = getTodayISO();
  await Promise.all([loadSummary(), loadTransactions()]);
});
