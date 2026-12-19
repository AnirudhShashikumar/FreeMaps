export class FollowMode {
  following = true;
  private positioned = false;
  private autoZoom = true;

  explore() {
    this.following = false;
  }

  userZoomed() {
    this.autoZoom = false;
  }

  recenter() {
    this.following = true;
  }

  framing(accuracy: number, zoom: number): { initial: boolean; zoom: number } | null {
    if (!this.following) return null;
    const initial = !this.positioned;
    this.positioned = true;
    const desiredZoom = Math.max(2, Math.min(17.5, 17.5 - Math.log2(Math.max(1, accuracy / 30))));

    if (initial) return { initial, zoom: this.autoZoom ? desiredZoom : zoom };
    if (this.autoZoom && desiredZoom - zoom >= 0.8) {
      return { initial, zoom: desiredZoom };
    }
    return null;
  }
}
