/** Loaded into the server process with `--import`: two conversions are missing, and the second one fails. */
import { conversions } from '../../src/server/conversions.js';

conversions.splice(
  0,
  conversions.length,
  { apply: (d) => d.exec("CREATE TABLE added (x); UPDATE run_posts SET text = 'converted'") },
  {
    apply: (d) => d.exec('DELETE FROM run_posts'),
    check() {
      throw new Error('the second conversion lost posts');
    },
  },
);
