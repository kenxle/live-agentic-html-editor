/*
 * read-when: Changing src/cli/install/accounts.ts, or when this test fails.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { accountsFromDscl, accountsFromPasswd, accountsFromUsersFolder, accountsHere } from "../../../../src/cli/install/accounts.ts";

test("the default user count reads interactive accounts only", () => {
  assert.deepEqual(accountsFromDscl("_www 70\njo 501\nsam 502\nnobody -2\nroot 0\n"), ["jo", "sam"]);
  assert.deepEqual(
    accountsFromPasswd(
      "root:x:0:0::/root:/bin/bash\njo:x:1000:1000::/home/jo:/bin/bash\nsvc:x:1001:1001::/:/usr/sbin/nologin\nnobody:x:65534:65534::/:/bin/false\n"
    ),
    ["jo"]
  );
  assert.deepEqual(
    accountsFromUsersFolder(["Public", "Default", "Default User", "All Users", "desktop.ini", "Jo", "Sam"]),
    ["Jo", "Sam"]
  );
  assert.deepEqual(accountsHere("plan9"), []);
});
