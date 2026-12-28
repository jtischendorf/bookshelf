// Paste the values Firebase shows you (SETUP.md) between the quotes.
// These are meant to be public. The rules you publish in Firebase protect everyone's shelf.
window.SHELF_CONFIG = {
  version: "3.7", released: "Dec 28, 2026",   // change both with every release; open apps compare this with their own
  firebase: {
    apiKey: "AIzaSyCS_3QPkE5Q-eyL5-Py7j0_3FmHnzLvhgA",
    authDomain: "my-bookshelf-2dd43.firebaseapp.com",
    projectId: "my-bookshelf-2dd43",
    appId: "1:48178628355:web:b3a23e68237af084618b36"
  },
  coverKey: "6LenvVAuAAAAAAdo3P4B_zknrDW0USdJgqphNXzW",                          // the site key from "Turn on cover reading"
  coverModel: "gemini-3.5-flash-lite", backupModel: "gemini-3.1-flash-lite",   // the Google model that reads covers
  booksKey: "AIzaSyA0t_d_pvr4AfaKKyvA_kRJNqDeaKpVF44",   // Google Books, from the My Bookshelf project. Only works on thebookroom.web.app and the old address
  helper: true,    // true once the background helper is running: phones then leave it a share of the day's lookups
  contactEmail: ""
};
