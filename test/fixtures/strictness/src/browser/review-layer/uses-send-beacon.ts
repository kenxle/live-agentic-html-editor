/*
 * read-when: Proving that the lint gate refuses sendBeacon, named or destructured.
 */

export function sent(port: Navigator): boolean {
  const { sendBeacon } = port;
  return port.sendBeacon("/x") && sendBeacon.length > 0;
}
