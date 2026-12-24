/** Never returns when `STOP_IN` names this place, so that the test can kill the process there. */
export async function stopIn(place: 'walk' | 'writer' | 'jev'): Promise<void> {
  if (process.env.STOP_IN !== place) return;
  console.log('STOPPED_THERE');
  await new Promise(() => {});
}
