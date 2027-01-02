import { useMemo, useState } from "react";
import { CheckIcon } from "./icons";
import { generationPosition, isElderly, lifespan, personEmoji } from "../lib/format";
import type { PublicTreeNode, PublicTreePayload } from "../lib/types";

const VISIBLE_PER_GENERATION = 6;

function generationHeading(generation: number): string {
  if (generation === 0) return "The founding generation";
  if (generation === 1) return "Their children";
  if (generation === 2) return "Grandchildren";
  if (generation === 3) return "Great-grandchildren";
  return generationPosition(generation);
}

/**
 * Read-only lineage for a public family house: one quiet row of lives per
 * generation, with open places marked so relatives know where they might fit.
 */
export function PublicLineage({ tree }: { tree: PublicTreePayload }) {
  const [expanded, setExpanded] = useState(false);

  const byId = useMemo(() => new Map(tree.nodes.map((node) => [node.id, node])), [tree.nodes]);

  const generations = useMemo(() => {
    const groups = new Map<number, PublicTreeNode[]>();
    for (const node of tree.nodes) {
      const bucket = groups.get(node.generation) ?? [];
      bucket.push(node);
      groups.set(node.generation, bucket);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => a - b)
      .map(([generation, nodes]) => ({
        generation,
        nodes: [...nodes].sort((a, b) => {
          const rankA = a.seniority_rank ?? 10_000;
          const rankB = b.seniority_rank ?? 10_000;
          if (rankA !== rankB) return rankA - rankB;
          if (a.birth_order !== b.birth_order) return a.birth_order - b.birth_order;
          return a.full_name.localeCompare(b.full_name);
        }),
      }));
  }, [tree.nodes]);

  const needsCollapse = generations.some((group) => group.nodes.length > VISIBLE_PER_GENERATION);

  return (
    <div className="public-lineage">
      <div className="public-lineage__stats">
        <span><b>{tree.stats.generations}</b> generations</span>
        <span><b>{tree.stats.total_nodes}</b> lives remembered</span>
        <span><b>{tree.stats.claimed_nodes}</b> on KinFolk</span>
        <span><b>{tree.stats.unclaimed_nodes}</b> places waiting</span>
      </div>

      {generations.map(({ generation, nodes }) => {
        const visible = expanded ? nodes : nodes.slice(0, VISIBLE_PER_GENERATION);
        const hidden = nodes.length - visible.length;
        return (
          <section className="lineage-gen" key={generation}>
            <header className="lineage-gen__head">
              <h4>{generationHeading(generation)}</h4>
              <span className="small muted">
                {nodes.length} {nodes.length === 1 ? "life" : "lives"}
              </span>
            </header>
            <div className="lineage-gen__grid">
              {visible.map((node) => {
                const parent = node.parent_node_id != null ? byId.get(node.parent_node_id) : null;
                const life = lifespan(node);
                return (
                  <article
                    key={node.id}
                    className={`lineage-person ${node.claimed ? "lineage-person--claimed" : ""}`}
                  >
                    <span className="lineage-person__avatar">
                      {node.photo_thumb_url ? (
                        <img src={node.photo_thumb_url} alt="" loading="lazy" />
                      ) : (
                        <span aria-hidden="true">{personEmoji(node.gender, isElderly(node))}</span>
                      )}
                    </span>
                    <div className="lineage-person__body">
                      <b className="lineage-person__name">
                        {node.full_name}
                        {node.spouse_name && <span> &amp; {node.spouse_name}</span>}
                      </b>
                      <span className="small muted lineage-person__meta">
                        {[
                          life || null,
                          parent ? `child of ${parent.full_name}` : generation === 0 ? "root of the house" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || generationPosition(node.generation)}
                      </span>
                      <span className="lineage-person__badges">
                        {node.claimed ? (
                          <span className="lineage-badge lineage-badge--claimed">
                            <CheckIcon size={11} /> On KinFolk
                          </span>
                        ) : (
                          <span className="lineage-badge lineage-badge--open">Place open</span>
                        )}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            {hidden > 0 && (
              <p className="small muted lineage-gen__more">
                …and {hidden} more {hidden === 1 ? "life" : "lives"} in this generation.
              </p>
            )}
          </section>
        );
      })}

      {needsCollapse && (
        <button
          type="button"
          className="btn btn--ghost btn--sm public-lineage__toggle"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
        >
          {expanded ? "Show fewer lives" : `Show all ${tree.stats.total_nodes} lives`}
        </button>
      )}
    </div>
  );
}
