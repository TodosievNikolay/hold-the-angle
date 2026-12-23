import { World } from './world';

/**
 * One picture of the roof for the leaderboard screen. The second monitor shares the booth PC's
 * graphics card with the game, so the board shows a still and leaves the live scene to the player.
 */
export function photographRoof(): string {
  const world = new World(document.createElement('div'));
  world.poseForBoard();
  world.render();
  const picture = world.renderer.domElement.toDataURL('image/jpeg', 0.9);
  world.dispose();
  return picture;
}
