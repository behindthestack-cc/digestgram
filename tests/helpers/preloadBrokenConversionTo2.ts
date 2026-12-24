/** Loaded into the server process with `--import`: the conversion to version 2 runs and then, before it is checked, says something about an old post. */
import { conversions } from '../../src/server/conversions.js';

const real = conversions[1]!;
conversions[1] = {
  ...real,
  apply(d) {
    real.apply(d);
    d.exec('UPDATE collection_posts SET comments = 1 WHERE id = (SELECT min(id) FROM collection_posts)');
  },
};
