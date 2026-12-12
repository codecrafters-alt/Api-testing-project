export default function Button({
  children,
  variant = "secondary",
  type = "button",
  ...props
}) {
  return (
    <button className={`ui-button button-${variant}`} type={type} {...props}>
      {children}
    </button>
  );
}
