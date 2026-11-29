// Public configuration. Nothing in this file is a secret:
// - The Client ID identifies the app to Google and is meant to be public.
// - The API key is restricted to this site's address and to the Google Picker API.
// Never add a client secret, a token, a sheet's contents, or any account numbers here.
window.RUNWAY_CONFIG = {
  CLIENT_ID: '678144968114-7hjqrkj8tislnmkkcsph3qgoj40r3e29.apps.googleusercontent.com',
  API_KEY: 'AIzaSyA9WJrPzpUYaombpE5o9H7G3QP81C_21kQ',
  PROJECT_NUMBER: '678144968114',
  TARGET_DATE: '2027-06-01',
  // Trips shown on the Trips page. Each trip's sheet needs a Summary tab and an Expenses tab. Runway only reads them.
  TRIPS: [
    { id: 'nashville-dec-2026', name: 'Nashville house hunting', spreadsheetId: '1lHeHTNaJSM5vc9CZIqBLWNOqiTUgxZNA5TbFTo7AIsA', startDate: '2026-12-05', endDate: '2026-12-13' }
  ]
};
