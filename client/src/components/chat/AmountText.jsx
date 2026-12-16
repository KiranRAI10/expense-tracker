import FormattedAmount from "../FormattedAmount";

// The assistant writes amounts as {{amt:123.45}} so they can be shown in the
// user's chosen currency, exactly like every other page.
const TOKEN = /\{\{amt:(-?\d+(?:\.\d+)?)\}\}/g;

const AmountText = ({ text }) => {
  const parts = [];
  let last = 0;
  let key = 0;
  String(text || "").replace(TOKEN, (match, value, index) => {
    if (index > last) parts.push(text.slice(last, index));
    parts.push(<FormattedAmount key={`a${key++}`} amount={Number(value)} className="font-mono font-semibold" />);
    last = index + match.length;
    return match;
  });
  if (last < String(text || "").length) parts.push(text.slice(last));
  return <>{parts}</>;
};

export default AmountText;
