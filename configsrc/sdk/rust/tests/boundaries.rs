//! The read-only core neither uses the network nor writes to the filesystem (SPEC §9). Checked
//! statically: the crate's own sources, and its dependency list.

use std::fs;
use std::path::Path;

const FORBIDDEN: &[&str] = &[
    "std::net",
    "std::process",
    "TcpStream",
    "UdpSocket",
    "Command::new",
    "fs::write",
    "File::create",
    "OpenOptions",
    "create_dir",
    "remove_file",
    "remove_dir",
    "fs::rename",
    "fs::copy",
    "fs::hard_link",
    "set_permissions",
    "os::unix::fs::symlink",
    "unsafe ",
];

#[test]
fn sources_use_no_network_process_or_writes() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for entry in fs::read_dir(&src).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_some_and(|extension| extension == "rs") {
            let text = fs::read_to_string(&path).unwrap();
            for token in FORBIDDEN {
                assert!(!text.contains(token), "{} uses {}", path.display(), token);
            }
        }
    }
}

#[test]
fn dependencies_are_the_reviewed_pure_crates() {
    let manifest =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml")).unwrap();
    let table: toml::Table = manifest.parse().unwrap();
    let dependencies: Vec<&String> = table["dependencies"].as_table().unwrap().keys().collect();
    assert_eq!(
        dependencies,
        ["sha2", "toml"],
        "a new dependency needs the same review"
    );
}
