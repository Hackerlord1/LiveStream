"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { fetchIptv } from "@/lib/iptv-client";
import { startWatching } from "@/lib/library";
import VodPlayer from "@/components/iptv/VodPlayer";
import Nav from "@/components/cinema/Nav";
import Footer from "@/components/cinema/Footer";
import TitleView, { libraryItemFor, MyListToggle, PlayButton, TitleMissing, TitleSkeleton, type TitleData } from "@/components/cinema/TitleView";

export default function MovieDetailPage() {
  const params = useParams();
  const movieId = String(params.id);
  // ?play=1 (the Play buttons on the Movies & Shows page, Continue Watching) starts it at once
  const autoplay = useSearchParams().get("play") === "1";

  const [movie, setMovie] = useState<TitleData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState(autoplay);

  useEffect(() => {
    let cancelled = false;
    fetchIptv<{ movie: TitleData }>(`/api/vod/${encodeURIComponent(movieId)}`)
      .then((data) => {
        if (cancelled) return;
        setMovie(data.movie);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [movieId, attempt]);

  const libraryItem = movie && libraryItemFor(movie, "vod", movieId);

  // Playing puts the movie in Continue Watching (the player then keeps its position)
  useEffect(() => {
    if (!playing || !libraryItem) return;
    startWatching({ ...libraryItem, key: `vod:${movieId}`, href: `/iptv/watch/movie/${encodeURIComponent(movieId)}?play=1` });
    // Once per play: the item's fields don't change while it plays
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, Boolean(libraryItem), movieId]);

  return (
    <>
      <Nav tab="movies" query="" />
      <main className="min-h-[100dvh] pb-20">
        {movie && libraryItem ? (
          <TitleView
            item={movie}
            kind="vod"
            player={
              playing && <VodPlayer sourcePath={`/api/vod/${encodeURIComponent(movieId)}/source`} resumeId={`vod:${movieId}`} title={libraryItem.name} />
            }
            actions={
              <>
                {!playing && (
                  <PlayButton
                    label="Play"
                    onClick={() => {
                      setPlaying(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  />
                )}
                <MyListToggle item={libraryItem} />
              </>
            }
          />
        ) : failed ? (
          <TitleMissing kind="vod" onRetry={() => setAttempt((a) => a + 1)} />
        ) : (
          <TitleSkeleton />
        )}
      </main>
      <Footer />
    </>
  );
}
