import { CreatorStudio } from "@/components/creator-studio";
import { getStocks } from "@/lib/stocks";

export default async function Page() {
  return <CreatorStudio stocks={await getStocks()} />;
}
