package configsrc

import (
	"sort"
	"strings"
	"unicode/utf8"

	toml "github.com/pelletier/go-toml/v2"
)

// ImportEdge is a normalized extends entry.
type ImportEdge struct {
	Source string `json:"source"`
}

// Manifest is the normalized manifest model at feature level C0.
type Manifest struct {
	Version int               `json:"version"`
	Root    bool              `json:"root"`
	Extends []ImportEdge      `json:"extends"`
	Sources map[string]string `json:"sources"`
}

var (
	v1TopLevel  = map[string]bool{"version": true, "root": true, "extends": true, "sources": true, "layers": true, "defaults": true, "sets": true}
	deferredTop = map[string]bool{"layers": true, "defaults": true, "sets": true}
	v1Edge      = map[string]bool{"source": true, "include": true, "add": true, "remove": true}
	deferredEdg = map[string]bool{"include": true, "add": true, "remove": true}
)

// SortedKeys returns keys in Unicode code point order (UTF-8 byte order), the
// iteration order shared by every implementation.
func SortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.Strings(keys) // Go strings compare bytewise: UTF-8 byte order == code point order
	return keys
}

// DecodeManifest decodes strict UTF-8, ignoring a leading BOM.
func DecodeManifest(data []byte) (string, error) {
	if !utf8.Valid(data) {
		return "", newError(ParseError, "manifest is not valid UTF-8")
	}
	return strings.TrimPrefix(string(data), "\uFEFF"), nil
}

func schemaError(format string, args ...any) error { return newError(ParseError, format, args...) }

// ParseManifest parses and structurally validates a manifest without filesystem access.
func ParseManifest(text string) (*Manifest, error) {
	text = strings.TrimPrefix(text, "\uFEFF") // explicit, not left to the TOML library
	var data map[string]any
	if err := toml.Unmarshal([]byte(text), &data); err != nil {
		return nil, &Error{Code: ParseError, Message: "invalid TOML: " + strings.SplitN(err.Error(), "\n", 2)[0], Cause: err}
	}
	version, ok := data["version"]
	if !ok {
		return nil, newError(UnsupportedVersion, `manifest is missing the required "version = 1"`)
	}
	if v, isInt := version.(int64); !isInt || v != 1 {
		return nil, newError(UnsupportedVersion, "unsupported manifest version; only version = 1 is supported")
	}
	keys := SortedKeys(data)
	for _, key := range keys {
		if !v1TopLevel[key] {
			return nil, schemaError("unknown field %q", key)
		}
	}
	for _, key := range keys {
		if deferredTop[key] {
			return nil, newError(UnsupportedFeature, "field %q is not supported by this implementation yet (planned for C2)", key)
		}
	}
	manifest := &Manifest{Version: 1, Extends: []ImportEdge{}, Sources: map[string]string{}}
	if raw, present := data["root"]; present {
		root, isBool := raw.(bool)
		if !isBool {
			return nil, schemaError(`"root" must be a boolean`)
		}
		manifest.Root = root
	}
	if raw, present := data["extends"]; present {
		edges, err := normalizeExtends(raw)
		if err != nil {
			return nil, err
		}
		manifest.Extends = edges
	}
	if raw, present := data["sources"]; present {
		table, isTable := raw.(map[string]any)
		if !isTable {
			return nil, schemaError(`"sources" must be a table`)
		}
		for _, key := range SortedKeys(table) {
			if err := ValidateFilenameKey(key); err != nil {
				return nil, err
			}
			value, isString := table[key].(string)
			if !isString {
				return nil, schemaError("sources.%q must be a string path", key)
			}
			if _, err := ValidateReference(value, "sources."+key); err != nil {
				return nil, err
			}
			manifest.Sources[key] = value
		}
	}
	return manifest, nil
}

func normalizeExtends(raw any) ([]ImportEdge, error) {
	if s, isString := raw.(string); isString {
		if _, err := ValidateReference(s, "extends"); err != nil {
			return nil, err
		}
		return []ImportEdge{{Source: s}}, nil
	}
	items, isArray := raw.([]any)
	if !isArray {
		return nil, schemaError(`"extends" must be a string, an array of strings or an array of tables`)
	}
	strs, tables := 0, 0
	for _, item := range items {
		switch item.(type) {
		case string:
			strs++
		case map[string]any:
			tables++
		}
	}
	if len(items) > 0 && strs != len(items) && tables != len(items) {
		return nil, schemaError(`"extends" must not mix strings and tables`)
	}
	edges := make([]ImportEdge, 0, len(items))
	for i, item := range items {
		if s, isString := item.(string); isString {
			if _, err := ValidateReference(s, "extends"); err != nil {
				return nil, err
			}
			edges = append(edges, ImportEdge{Source: s})
			continue
		}
		table := item.(map[string]any)
		for _, key := range SortedKeys(table) {
			if !v1Edge[key] {
				return nil, schemaError("unknown field %q in extends[%d]", key, i)
			}
			if deferredEdg[key] {
				return nil, newError(UnsupportedFeature, "selection field %q in extends[%d] is not supported yet (planned for C2)", key, i)
			}
		}
		source, present := table["source"]
		if !present {
			return nil, schemaError("extends[%d] is missing \"source\"", i)
		}
		s, isString := source.(string)
		if !isString {
			return nil, newError(InvalidPath, "invalid path in extends[%d].source: expected a string", i)
		}
		if _, err := ValidateReference(s, "extends.source"); err != nil {
			return nil, err
		}
		edges = append(edges, ImportEdge{Source: s})
	}
	return edges, nil
}
