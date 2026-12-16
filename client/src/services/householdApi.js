import api from "./api";

// Thin wrappers around the /households endpoints (re-uses the shared axios
// instance, so the auth header and 401 handling work exactly as elsewhere).
const data = (p) => p.then((r) => r.data);

export const isConflict = (err) => err?.response?.status === 409;

export const householdApi = {
  list: () => data(api.get("/households")),
  create: (name) => data(api.post("/households", { name })),
  join: (inviteCode) => data(api.post("/households/join", { inviteCode })),
  get: (id) => data(api.get(`/households/${id}`)),
  rename: (id, name, version) => data(api.patch(`/households/${id}`, { name, version })),
  remove: (id) => data(api.delete(`/households/${id}`)),
  regenerateInvite: (id) => data(api.post(`/households/${id}/invite/regenerate`)),

  setRole: (id, userId, role) => data(api.patch(`/households/${id}/members/${userId}`, { role })),
  removeMember: (id, userId) => data(api.delete(`/households/${id}/members/${userId}`)),
  transferOwnership: (id, userId) => data(api.post(`/households/${id}/transfer-ownership`, { userId })),

  categories: (id) => data(api.get(`/households/${id}/categories`)),
  summary: (id, month) => data(api.get(`/households/${id}/summary`, { params: { month } })),
  expenses: (id, params) => data(api.get(`/households/${id}/expenses`, { params })),
  createExpense: (id, body) => data(api.post(`/households/${id}/expenses`, body)),
  updateExpense: (id, expenseId, body) => data(api.patch(`/households/${id}/expenses/${expenseId}`, body)),
  deleteExpense: (id, expenseId, version) =>
    data(api.delete(`/households/${id}/expenses/${expenseId}`, { params: { version } })),

  saveBudget: (id, body) => data(api.post(`/households/${id}/budgets`, body)),
  deleteBudget: (id, budgetId, version) =>
    data(api.delete(`/households/${id}/budgets/${budgetId}`, { params: { version } })),
};
