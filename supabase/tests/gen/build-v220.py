#!/usr/bin/env python3
"""Builds supabase/tests/20261201_v220_phst_officer_upload_tests.sql: the template with the migration inlined verbatim."""
import os
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(os.path.dirname(here))
mig = open(os.path.join(root, "migrations", "20261201090000_v220_phst_officer_upload.sql")).read()
assert "$sql$" not in mig
tpl = open(os.path.join(here, "v220_template.sql")).read()
open(os.path.join(root, "tests", "20261201_v220_phst_officer_upload_tests.sql"), "w").write(tpl.replace("@@MIGRATION@@", mig.rstrip()))
print("ok")
