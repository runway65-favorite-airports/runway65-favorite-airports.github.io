// Public configuration. Nothing in this file is a secret:
// - The Client ID identifies the app to Google and is meant to be public.
// - The API key is restricted to this site's address and to the Google Picker API.
// Never add a client secret, a token, a sheet's contents, or any account numbers here.
window.RUNWAY_CONFIG = {
  CLIENT_ID: '678144968114-7hjqrkj8tislnmkkcsph3qgoj40r3e29.apps.googleusercontent.com',
  API_KEY: 'AIzaSyA9WJrPzpUYaombpE5o9H7G3QP81C_21kQ',
  PROJECT_NUMBER: '678144968114',
  TARGET_DATE: '2027-06-01',
  // Trips shown on the Trips page. Each entry is one Google Sheet that Runway only reads.
  // The "Travel expenses" sheet holds every trip: its Expenses tab has a Trip column, and its Trips tab lists each trip
  // (Start, End, Move-related Yes/No). Runway finds columns by header name. New trips are added in that sheet, not here.
  // The Nashville entry is the old single-trip sheet. Delete that line once the Travel expenses entry shows the right totals.
  TRIPS: [
    { id: 'travel', name: 'Travel expenses (all trips)', spreadsheetId: '1xQAFI59et_8jyidELArxGc9RBm4maQnfFYBDMCWTHkU', startDate: '2026-12-05', endDate: '2030-12-31' },
    { id: 'nashville-dec-2026', name: 'Nashville house hunting (old sheet)', spreadsheetId: '1lHeHTNaJSM5vc9CZIqBLWNOqiTUgxZNA5TbFTo7AIsA', startDate: '2026-12-05', endDate: '2026-12-13' }
  ]
};
