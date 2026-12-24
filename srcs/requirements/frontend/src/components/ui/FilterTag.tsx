import CloseButton from "@/components/ui/Button/CloseButton";

/** An active filter, with a cross to remove it. */
export default function FilterTag({children, onClick, onRemove}: {children: string, onClick: () => void, onRemove: () => void}) {
    // the separator is outside the close button: only the cross moves on hover
    return (<div className="rounded-media border flex items-center">
        <span onClick={onClick} className="font-hairline tracking-wider text-sm px-2 whitespace-nowrap cursor-pointer">{children}</span>
        <span className="border-l self-stretch flex items-center">
            <CloseButton size={20} className="px-1" onClickAction={onRemove}/>
        </span>
    </div>);
}
