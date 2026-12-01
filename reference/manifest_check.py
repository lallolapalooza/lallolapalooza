"""Minimal Office Add-in manifest validator.

Checks the structural requirements common to task-pane add-ins for Excel and Word. It is a
pre-flight check, not the full Office schema validator.
"""

import xml.etree.ElementTree as ET

NS = {"o": "http://schemas.microsoft.com/office/appforoffice/1.1"}

REQUIRED = [
    "o:Id", "o:Version", "o:ProviderName", "o:DefaultLocale",
    "o:DisplayName", "o:Description",
]


def validate(path: str) -> list:
    errs = []
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError as e:
        return [f"xml: {e}"]
    if not root.tag.endswith("OfficeApp"):
        errs.append("root must be OfficeApp")
    if root.get("xsi:type") not in (None, "TaskPaneApp"):
        errs.append("xsi:type must be TaskPaneApp (or omitted)")
    for tag in REQUIRED:
        if root.find(tag, NS) is None:
            errs.append(f"missing {tag}")
    hosts = root.find("o:Hosts", NS)
    if hosts is None or not list(hosts):
        errs.append("missing Hosts/Host")
    else:
        names = [h.get("Name") for h in hosts]
        if not any(n in ("Workbook", "Document") for n in names):
            errs.append("Hosts must include Workbook (Excel) or Document (Word)")
    ds = root.find("o:DefaultSettings", NS)
    if ds is None:
        errs.append("missing DefaultSettings")
    else:
        src = ds.find("o:SourceLocation", NS)
        if src is None or not (src.get("DefaultValue") or "").startswith("https://"):
            errs.append("SourceLocation must be an https URL")
    perms = root.find("o:Permissions", NS)
    if perms is None or (perms.text or "").strip() not in ("ReadDocument", "ReadWriteDocument"):
        errs.append("Permissions (child of OfficeApp) must be ReadDocument or ReadWriteDocument")
    return errs


SAMPLE = """<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1"
 xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
 xsi:type="TaskPaneApp">
  <Id>00000000-0000-4000-8000-000000000000</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>lallolapalooza</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="GridCraft Collab"/>
  <Description DefaultValue="Collaborative editing task pane"/>
  <Hosts><Host Name="Workbook"/></Hosts>
  <DefaultSettings>
    <SourceLocation DefaultValue="https://localhost:3000/taskpane.html"/>
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
</OfficeApp>
"""


def self_test() -> None:
    import tempfile, os
    fd, p = tempfile.mkstemp(suffix=".xml")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(SAMPLE)
    try:
        errs = validate(p)
        assert errs == [], errs
        bad = SAMPLE.replace("<Permissions>ReadWriteDocument</Permissions>", "<Permissions>WriteDocument</Permissions>")
        with open(p, "w", encoding="utf-8") as f:
            f.write(bad)
        assert validate(p)
    finally:
        os.unlink(p)
    print("ok")


if __name__ == "__main__":
    self_test()
