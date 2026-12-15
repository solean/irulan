import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

import { SkeletonLine } from "./bookshelf";
import { ArrowLeftIcon } from "./icons";

export const BookDetailSkeleton = () => (
  <div aria-busy="true" className="page page-narrow stack-lg">
    <div className="detail-page-header">
      <Button asChild className="backlink" size="sm" variant="ghost">
        <Link to="/">
          <ArrowLeftIcon />
          Bookshelf
        </Link>
      </Button>
    </div>

    <section aria-hidden="true" className="detail-hero">
      <div className="detail-cover-clickable">
        <div className="book-cover book-cover-large">
          <div className="skeleton-block skeleton-cover" />
        </div>
      </div>
      <div className="detail-identity stack-md">
        <div className="stack-xs">
          <SkeletonLine className="skeleton-line-heading" />
          <SkeletonLine className="skeleton-line-author" />
          <SkeletonLine className="skeleton-line-meta" />
        </div>

        <div className="detail-actions">
          <div className="skeleton-button" />
          <div className="skeleton-button" />
        </div>
        <div className="detail-facts stack-lg">
          <SkeletonLine className="skeleton-line-medium" />
          <SkeletonLine className="skeleton-line-small" />
          <SkeletonLine className="skeleton-line-medium" />
        </div>
      </div>
    </section>
  </div>
);

export const SettingsSkeleton = () => (
  <div aria-busy="true" className="page page-narrow stack-lg">
    <section aria-hidden="true" className="panel stack-md">
      <div className="stack-xs">
        <SkeletonLine className="skeleton-line-heading" />
        <SkeletonLine className="skeleton-line-paragraph" />
        <SkeletonLine className="skeleton-line-medium" />
      </div>

      <div className="stack-sm">
        <div className="stack-xs">
          <SkeletonLine className="skeleton-line-label" />
          <div className="skeleton-input" />
        </div>
        <div className="inline-actions" aria-hidden="true">
          <div className="skeleton-button" />
          <div className="skeleton-button skeleton-button-secondary" />
        </div>
      </div>
    </section>
  </div>
);

