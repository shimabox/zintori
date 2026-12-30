/**
 * X's page for writing a post, with `text` filled in and `link` on a line of
 * its own after it. Whether to post is decided there.
 */
export function xPostUrl(text: string, link: string): string {
  // The link goes in the text: X would put one given apart (`url`) beside the hashtag.
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${text}\n${link}`)}`;
}
