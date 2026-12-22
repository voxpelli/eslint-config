// The regex experiment's own fixture: no-useless-escape, every escape reported on its own.

export const strings = ['\a\b\c', "\'", '\"', '\d \e \f', '\
', 'a\-b\.c']
export const template = `\a \$ \${x} $\{y} \` \{ ${'\q'} \} ${1}\.`
export const tagged = String.raw`\a \.`
export const regexes = [/\.\:\-/, /[\.\-a-]/, /[a\-z]/, /[\-a]/, /[\^a]/, /[a\^]/, /\//, /[\/]/]
export const many = /\:\;\'\"/
export const jsxLike = { 'a\.b': '\%' }
export const astral = '\😀'
export const crlf = '\
'
