//! Usage: `cargo run -p fixture-harness --bin gen-fixtures`

fn main() -> std::io::Result<()> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../fixtures");
    for (id, bundle) in fixture_harness::all() {
        let dir = root.join(id);
        std::fs::create_dir_all(&dir)?;
        for file in &bundle.files {
            std::fs::write(dir.join(&file.name), &file.content)?;
        }
        println!("{id}: {:?}", bundle.report.status);
    }
    Ok(())
}
