mod scope_rules;

use std::process::ExitCode;

fn main() -> ExitCode {
    polint::runner::run_cli(vec![
        scope_rules::no_const_assign(),
        scope_rules::no_class_assign(),
        scope_rules::no_func_assign(),
        scope_rules::no_import_assign(),
        scope_rules::no_redeclare(),
        scope_rules::no_global_assign(),
        scope_rules::probe_facts(),
    ])
}
