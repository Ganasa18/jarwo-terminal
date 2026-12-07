// English for parent folders of several repos: adding one
// (domains/workspace/components/add-folder), the sidebar tree
// (app/layout/sidebar), "Bekerja di" in the new-session dialog and the
// parent folder's Git pane (domains/workspace/components/git-pane/parent-pane.ts).
export const EN_PARENT: Record<string, string> = {
  // Adding a folder
  "Tambah workspace": "Add a workspace",
  "Folder ini berisi {0} repo git": "This folder holds {0} git repos",
  "Bukan repo sendiri. Pilih cara memakainya.": "It is not a repo itself. Choose how to use it.",
  "Sebagai folder induk": "As a parent folder",
  "Satu sesi agen bisa bekerja di semua repo sekaligus. Tiap repo tetap terlihat di bawahnya, dengan branch dan perubahannya.": "One agent session can work across every repo at once. Each repo is still listed under it, with its branch and changes.",
  "disarankan": "recommended",
  "Tiap repo jadi workspace sendiri": "Each repo as its own workspace",
  "Seperti biasa: satu sesi per repo.": "As usual: one session per repo.",
  "Repo di dalamnya": "Repos inside",
  "{0} file berubah": "{0} files changed",
  "bersih": "clean",
  "tidak disentuh {0} hari": "untouched for {0} days",
  "Tambah folder induk": "Add parent folder",
  "Tambah {0} workspace": "Add {0} workspaces",
  "Repo yang tidak dicentang tidak dilihat agen dan tidak muncul di sidebar.": "Unticked repos are not seen by the agent and not listed in the sidebar.",
  "Pilih setidaknya satu repo": "Pick at least one repo",
  // The sidebar tree
  "Tambah folder proyek (atau folder berisi beberapa repo)": "Add a project folder (or a folder holding several repos)",
  "{0} sesi jalan": "{0} sessions running",
  "{0} repo": "{0} repos",
  "Sesi di luar workspace": "Sessions outside a workspace",
  "Belum ada workspace. Klik + untuk menambah folder proyek.": "No workspace yet. Click + to add a project folder.",
  // New session
  "Bekerja di": "Work in",
  "Semua repo": "All repos",
  // The parent folder's Git pane
  "Satu pesan, satu commit di tiap repo yang berubah": "One message, one commit in each changed repo",
  "Klik nama repo untuk riwayat dan pull request-nya. Pull request dibuat per repo.": "Click a repo's name for its history and pull requests. Pull requests are made per repo.",
  "Lipat": "Fold",
  "Lepas semua file repo ini": "Leave out every file of this repo",
  "Ikutkan semua file repo ini": "Include every file of this repo",
  "Buka Git {0}: riwayat, pull request": "Open Git for {0}: history, pull requests",
  "Commit di {0} repo": "Commit in {0} repos",
  "Commit & push semua": "Commit & push all",
  "Belum ada file yang dipilih": "No files picked yet",
  "Commit & push…": "Committing & pushing…",
  "Di-commit di {0}": "Committed in {0}",
  "Di-commit dan di-push di {0}": "Committed and pushed in {0}",
};
