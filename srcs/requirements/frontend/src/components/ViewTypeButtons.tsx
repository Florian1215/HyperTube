import {GridIcon, ListIcon} from "@/components/Icons";
import IconButton from "@/components/ui/Button/IconButton";
import {tViewType} from "@/types/utils";

export default function ViewTypeButtons({viewType, onChange}: {viewType: tViewType, onChange: (viewType: tViewType) => void}) {
    return (<div className="flex shrink-0 gap-4">
        <IconButton color={viewType === "grid" ? "dblack" : "gray"} accent={true} onClick={() => onChange("grid")}><GridIcon color="current"/></IconButton>
        <IconButton color={viewType === "list" ? "dblack" : "gray"} accent={true} onClick={() => onChange("list")}><ListIcon color="current"/></IconButton>
    </div>);
}
