import VisitorsDashboard from "@/components/visitors/VisitorsDashboard";

export const metadata = {
  title: "방문자 · 보드게임 허브",
  robots: { index: false, follow: false },
};

/**
 * Visitor list (who visited, who came back), for site admins only: the rows
 * come from `admin_list_visitors()`, which checks the login in the database.
 */
export default function VisitorsPage() {
  return <VisitorsDashboard />;
}
