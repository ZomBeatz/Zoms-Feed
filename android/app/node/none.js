// Things only the computer version does: opening connections and files by itself. On the phone the app
// does both, so nothing here is ever called.
const no = () => { throw new Error('Not on the phone'); };
export const pipeline = no;
export default { readFileSync: no, get: no, request: no, lookup: no };
