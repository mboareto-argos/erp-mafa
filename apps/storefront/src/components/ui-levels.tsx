/** Cinco marcas, com o valor também em texto para leitor de tela. */
export function Levels({
  items,
  className,
}: {
  items: { label: string; value: number }[];
  className: string;
}) {
  return (
    <dl className={className}>
      {items.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span className="sr">{value} de 5</span>
            {[1, 2, 3, 4, 5].map((step) => (
              <i key={step} className={step <= value ? 'on' : undefined} />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}
