import { CreatorStudio } from "@/components/creator-studio";
import { forPage, getStocks } from "@/lib/stocks";

export default async function Page() {
  return <CreatorStudio stocks={forPage(await getStocks())} />;
}
