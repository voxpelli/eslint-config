import { writeFileSync } from 'node:fs';
writeFileSync(new URL('./SENTINEL', import.meta.url), 'executed');
export default [];
