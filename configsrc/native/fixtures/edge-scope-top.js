// n/no-path-concat: a top-level binding of __dirname shadows the module global everywhere in the file.
const __dirname = '/srv'
export const top = __dirname + '/x'
