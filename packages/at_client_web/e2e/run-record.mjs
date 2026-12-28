// The run-record name rule: 1 to 64 letters, digits, _ : . or -.
const NAME = /^[A-Za-z0-9_:.-]{1,64}$/;

/** Whether [value] is a run-record name: a string of 1 to 64 letters, digits, _ : . or -. */
export function isName(value) {
  return typeof value === 'string' && NAME.test(value);
}
