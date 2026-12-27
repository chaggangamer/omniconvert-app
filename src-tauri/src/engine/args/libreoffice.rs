use super::{add, new_step};
use crate::engine::planning::stage_copy;
use crate::engine::{Engine, FileInfo, Operation, Step};
use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use url::Url;

pub(in crate::engine) fn plan_office(
    item: &FileInfo,
    format: &str,
    output: &Path,
    stage: &Path,
    index: usize,
    operation: Operation,
    cancelled: &AtomicBool,
) -> Result<Step, String> {
    if operation != Operation::Convert {
        return Err("Office documents support conversion only.".into());
    }
    if item.format == format {
        return Err("Choose a different output format for this office document.".into());
    }
    let workspace = stage.join(".work").join(format!("office-{index}"));
    let profile = workspace.join("profile");
    fs::create_dir_all(profile.join("user")).map_err(|error| error.to_string())?;
    fs::write(
        profile.join("user/registrymodifications.xcu"),
        OFFICE_CONFIGURATION,
    )
    .map_err(|error| error.to_string())?;
    let name = output
        .file_stem()
        .ok_or("Invalid office output filename.")?
        .to_string_lossy();
    let input = workspace.join(format!("{name}.{}", item.format));
    stage_copy(Path::new(&item.path), &input, cancelled)?;
    let profile = Url::from_directory_path(profile)
        .map_err(|_| "Could not prepare LibreOffice profile path.")?;
    let mut args = Vec::new();
    add(
        &mut args,
        &[
            &format!("-env:UserInstallation={profile}"),
            "--headless",
            "--nologo",
            "--nodefault",
            "--norestore",
        ],
    );
    if matches!(item.format.as_str(), "csv" | "tsv") {
        let separator = if item.format == "tsv" { "9" } else { "44" };
        args.push(format!("--infilter=Text - txt - csv (StarCalc):{separator},34,76,1,,0,true,false,true,false,false,0,false").into());
    }
    let export_filter = if format == "csv" {
        "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,true,false"
    } else {
        format
    };
    add(&mut args, &["--convert-to", export_filter, "--outdir"]);
    args.push(stage.as_os_str().to_owned());
    args.push(input.into_os_string());
    Ok(new_step(Engine::LibreOffice, args))
}

const OFFICE_CONFIGURATION: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
    <prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
  </item>
  <item oor:path="/org.openoffice.Office.Calc/Content/Update">
    <prop oor:name="Link" oor:op="fuse"><value>1</value></prop>
  </item>
  <item oor:path="/org.openoffice.Office.Calc/Formula/Load">
    <prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>1</value></prop>
    <prop oor:name="ODFRecalcMode" oor:op="fuse"><value>1</value></prop>
  </item>
  <item oor:path="/org.openoffice.Office.Writer/Content/Update">
    <prop oor:name="Link" oor:op="fuse"><value>2</value></prop>
    <prop oor:name="Field" oor:op="fuse"><value>false</value></prop>
    <prop oor:name="Chart" oor:op="fuse"><value>false</value></prop>
  </item>
</oor:items>
"#;
