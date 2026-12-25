// Build-time flags, read from Vite env files (.env.local, .env.production, …).

// false (default): the app runs entirely in the browser, exactly as before. No login;
//   receipts, history and shop info stay in localStorage.
// true: the app uses the Laravel API, the receipt-pdf-api project (same origin). Sign-in is required,
//   and shop info is shared by every device and staff member.
export const API_ENABLED = import.meta.env.VITE_API_ENABLED === 'true'
