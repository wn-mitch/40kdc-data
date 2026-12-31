<script lang="ts">
  // Send the matchup to someone: a link that reopens it in Salvo, or a picture of the result.
  import { salvo } from "./store.svelte.js";
  import { matchupLink } from "./share-link.js";
  import { shareCardPng, type ShareCard } from "./share-card.js";

  let { card }: { card: ShareCard } = $props();

  let status = $state("");
  let imageUrl = $state<string | null>(null);
  let busy = $state(false);

  const link = () => matchupLink(location.href, salvo.toShared());

  function flash(message: string): void {
    status = message;
    setTimeout(() => {
      if (status === message) status = "";
    }, 2500);
  }

  async function copyLink(): Promise<void> {
    const url = link();
    try {
      await navigator.clipboard.writeText(url);
      flash("Link copied");
    } catch {
      window.prompt("Copy this link:", url);
    }
  }

  async function shareImage(): Promise<void> {
    busy = true;
    try {
      const png = await shareCardPng(card);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = URL.createObjectURL(png);
      const file = new File([png], "salvo.png", { type: "image/png" });
      // Phones get the share sheet, with the link beside the picture.
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: link() });
          return;
        } catch (err) {
          if ((err as Error).name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        flash("Image copied — paste it anywhere");
      } catch {
        flash("Image ready — save it below");
      }
    } catch (err) {
      flash(`Couldn't draw the image: ${(err as Error).message}`);
    } finally {
      busy = false;
    }
  }
</script>

<div class="share-bar">
  <button class="primary" onclick={shareImage} disabled={busy}>{busy ? "Drawing…" : "Share image"}</button>
  <button onclick={copyLink}>Copy link</button>
  {#if imageUrl}
    <a class="save" href={imageUrl} download="salvo.png">Save PNG</a>
  {/if}
  <span class="status dim" role="status">{status}</span>
</div>

<style>
  .share-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .save { font-size: var(--text-xs); }
  .status { font-size: var(--text-xs); }
  .status:empty { display: none; }
  /* A narrow projection has no room beside its title: the bar takes its own row. */
  @container projection (max-width: 560px) {
    .share-bar { position: static; margin-bottom: var(--space-3); }
  }
</style>
