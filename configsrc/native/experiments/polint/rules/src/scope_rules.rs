// Scope-based ESLint core rules, rebuilt on polint's symbol and reference facts.
// An experiment: each rule is compared with ESLint per (file, line) by the differential.
use polint::sdk::prelude::*;

const READONLY_GLOBALS: &str = include_str!("readonly_globals.txt");

fn is_write(kind: ReferenceKind) -> bool {
    matches!(kind, ReferenceKind::Write | ReferenceKind::ReadWrite | ReferenceKind::Assignment)
}

fn report_writes(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>, kind: SymbolKind, what: &str) {
    for symbol in symbols.by_kind(kind) {
        for reference in references.to(symbol.id) {
            if !is_write(reference.kind) {
                continue;
            }
            if let Some(span) = &reference.primary_span {
                ctx.error(span, format!("'{}' is a {what}.", symbol.name));
            }
        }
    }
}

#[polint::rule(id = "eslint/no-const-assign", description = "no-const-assign on symbol facts.", severity = "error")]
pub(crate) fn no_const_assign(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>) -> RuleResult {
    report_writes(ctx, symbols, references, SymbolKind::Constant, "constant");
    Ok(())
}

#[polint::rule(id = "eslint/no-class-assign", description = "no-class-assign on symbol facts.", severity = "error")]
pub(crate) fn no_class_assign(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>) -> RuleResult {
    report_writes(ctx, symbols, references, SymbolKind::Class, "class");
    Ok(())
}

#[polint::rule(id = "eslint/no-func-assign", description = "no-func-assign on symbol facts.", severity = "error")]
pub(crate) fn no_func_assign(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>) -> RuleResult {
    report_writes(ctx, symbols, references, SymbolKind::Function, "function");
    Ok(())
}

#[polint::rule(id = "eslint/no-import-assign", description = "no-import-assign on symbol facts.", severity = "error")]
pub(crate) fn no_import_assign(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>) -> RuleResult {
    report_writes(ctx, symbols, references, SymbolKind::Import, "import binding");
    Ok(())
}

#[polint::rule(id = "eslint/no-redeclare", description = "no-redeclare (builtinGlobals: false) on symbol facts.", severity = "error")]
pub(crate) fn no_redeclare(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>) -> RuleResult {
    for symbol in symbols.iter() {
        // Known gap: a var that redeclares a catch parameter (Annex B) is reported here but
        // not by ESLint; the public facts do not tell a catch parameter from a function's.
        let mut spans: Vec<Span> = symbols
            .definitions(symbol.id)
            .filter_map(|definition| definition.primary_span.clone())
            .collect();
        if spans.len() < 2 {
            continue;
        }
        spans.sort_by_key(|span| span.start_byte);
        for span in spans.iter().skip(1) {
            ctx.error(span, format!("'{}' is already defined.", symbol.name));
        }
    }
    Ok(())
}

#[polint::rule(id = "eslint/no-global-assign", description = "no-global-assign on unresolved references.", severity = "error")]
pub(crate) fn no_global_assign(ctx: &mut RuleCtx<'_>, references: References<'_>) -> RuleResult {
    let globals: Vec<&str> = READONLY_GLOBALS.lines().filter(|line| !line.is_empty()).collect();
    for reference in references.unresolved() {
        if !is_write(reference.kind) || !globals.contains(&reference.name.as_str()) {
            continue;
        }
        if let Some(span) = &reference.primary_span {
            ctx.error(span, format!("Read-only global '{}' should not be modified.", reference.name));
        }
    }
    Ok(())
}

// Probe: one diagnostic per symbol and reference kind, to see what the facts hold.
#[polint::rule(id = "probe/facts", description = "Dump symbol and reference kinds.", severity = "warn")]
pub(crate) fn probe_facts(ctx: &mut RuleCtx<'_>, symbols: Symbols<'_>, references: References<'_>) -> RuleResult {
    for symbol in symbols.iter() {
        if let Some(span) = &symbol.primary_span {
            ctx.warn(span, format!("symbol {} {:?} defs={}", symbol.name, symbol.kind, symbols.definitions(symbol.id).count()));
        }
    }
    for reference in references.iter() {
        if let Some(span) = &reference.primary_span {
            ctx.warn(span, format!("ref {} {:?} {:?}", reference.name, reference.kind, reference.status));
        }
    }
    Ok(())
}
