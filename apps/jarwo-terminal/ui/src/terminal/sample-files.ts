// Files of the sample workspace for the Kode view preview (outside Buddy).
const BACKUP_HEAD = `use std::path::Path;

/// Copy every file of \`src\` to \`out\`.
pub fn backup(src: &Path, out: &Path) -> Result<()> {
    let manifest = Vec::new();
    for file in walk(src)? {
        let bytes = fs::read(&file)?;
        std::fs::write(out.join(entry_name(&file)), bytes)?;
    }
    Ok(())
}

fn entry_name(file: &Path) -> String {
    file.file_name().unwrap_or_default().to_string_lossy().into()
}
`;

const BACKUP = `use std::path::Path;
use crate::manifest::{Manifest, Entry};

/// Copy every file of \`src\` to \`out\`, with its md5 in the manifest.
pub fn backup(src: &Path, out: &Path) -> Result<Manifest> {
    let mut manifest = Manifest::default();
    for file in walk(src)? {
        let bytes = std::fs::read(&file)?;
        let sum = md5::compute(&bytes);
        manifest.push(Entry { name: entry_name(&file), sum });
        std::fs::write(out.join(entry_name(&file)), bytes)?;
    }
    Ok(manifest)
}

fn entry_name(file: &Path) -> String {
    file.file_name().unwrap_or_default().to_string_lossy().into()
}
`;

export const SAMPLE_FILES: Record<string, string> = {
  "apps/band-tool/src/backup.rs": BACKUP,
  "apps/band-tool/src/manifest.rs": "/// One line per file: name + md5.\npub struct Manifest {\n    entries: Vec<Entry>,\n}\n\npub struct Entry {\n    pub name: String,\n    pub sum: md5::Digest,\n}\n",
  "apps/band-tool/Cargo.toml": "[package]\nname = \"band-tool\"\nversion = \"0.1.0\"\nedition = \"2021\"\n\n[dependencies]\nmd5 = \"0.7\"\n",
  "AGENTS.md": "# AGENTS.md\n\nKode di folder per komponen.\n",
  "README.md": "# my-app\n",
};

export const SAMPLE_HEAD: Record<string, string> = {
  "apps/band-tool/src/backup.rs": BACKUP_HEAD,
  "apps/band-tool/Cargo.toml": "[package]\nname = \"band-tool\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
  "AGENTS.md": "# AGENTS.md\n\nKode di folder per komponen.\n",
  "README.md": "# my-app\n",
};
