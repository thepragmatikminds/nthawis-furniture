grant delete on public.orders to authenticated;

drop policy if exists "Admins can delete cancelled orders" on public.orders;
create policy "Admins can delete cancelled orders"
  on public.orders for delete to authenticated
  using ((select public.is_admin()) and status = 'cancelled');
