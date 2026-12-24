/** Loaded into the server process with `--import`: the conversion fails after its changes were committed. */
import { conversions } from '../../src/server/conversions.js';

conversions[0] = {
  apply(d) {
    d.exec('DELETE FROM run_posts WHERE msg_id = 2; COMMIT');
    throw new Error('interrupted');
  },
};
