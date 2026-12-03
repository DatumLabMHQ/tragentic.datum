'use client';
// The left pane: shadcn Sidebar, inset, collapsing to icons (cmd+b or the rail). Navigation is data
// from site.config.ts; an entry with children opens as a Collapsible whose label still goes to the
// page and whose chevron opens the list. Icons are Phosphor only, named in the config and mapped here.
import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowSquareOutIcon, BellIcon, DotsThreeIcon, RobotIcon, BookOpenIcon, CaretRightIcon, ChartLineUpIcon, FolderIcon, GearIcon, HouseIcon,
  LayoutIcon, ListChecksIcon, MagnifyingGlassIcon, PaletteIcon, ShieldIcon, UserCircleIcon, SparkleIcon, SquaresFourIcon, TableIcon, TextboxIcon, UsersThreeIcon,
} from '@phosphor-icons/react';
import { PRESENTER, site } from '@/site.config';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { isActive, NAV_CHILDREN_MAX, type IconMap } from '@/lib/nav';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuAction,
  SidebarMenuButton, SidebarMenuItem, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarRail,
} from '@/components/ui/sidebar';

const ICONS: IconMap = {
  home: <HouseIcon />, palette: <PaletteIcon />, squares: <SquaresFourIcon />, layout: <LayoutIcon />, table: <TableIcon />,
  list: <ListChecksIcon />, form: <TextboxIcon />, users: <UsersThreeIcon />, gear: <GearIcon />, book: <BookOpenIcon />,
  chart: <ChartLineUpIcon />, bell: <BellIcon />, folder: <FolderIcon />, search: <MagnifyingGlassIcon />, sparkle: <SparkleIcon />, shield: <ShieldIcon />, user: <UserCircleIcon />,
};

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const path = usePathname();
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="data-[slot=sidebar-menu-button]:p-1.5!" render={<Link href="/" />}>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-foreground text-xs font-semibold text-background">{(site.owner.includes(' ') ? site.owner.split(' ').map((w) => w[0]).join('') : site.owner).slice(0, 2)}</span>
              <span className="flex min-w-0 flex-col leading-tight"><span className="truncate text-sm font-semibold">{site.owner}</span><span className="truncate text-xs text-muted-foreground">Society treasury</span></span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {site.nav.map((n) => {
                const rows = n.children ?? [];
                const button = (
                  <SidebarMenuButton tooltip={n.label} isActive={isActive(n.href, path)} render={<Link href={n.href} />}>
                    {(n.icon && ICONS[n.icon]) ?? <SquaresFourIcon />}<span>{n.label}</span>
                  </SidebarMenuButton>
                );
                if (!rows.length) return <SidebarMenuItem key={n.href}>{button}</SidebarMenuItem>;
                return (
                  <Collapsible key={n.href} defaultOpen={isActive(n.href, path)} className="group/collapsible" render={<SidebarMenuItem />}>
                    {button}
                    <CollapsibleTrigger render={<SidebarMenuAction showOnHover={false} aria-label={`Open ${n.label.toLowerCase()} list`} />}>
                      <CaretRightIcon className="transition-transform group-data-[open]/collapsible:rotate-90" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {rows.slice(0, NAV_CHILDREN_MAX).map((r) => (
                          <SidebarMenuSubItem key={r.href}>
                            <SidebarMenuSubButton size="sm" isActive={path === r.href} render={<Link href={r.href} />}><span className="truncate">{r.label}</span></SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                        {rows.length > NAV_CHILDREN_MAX ? (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton size="sm" render={<Link href={n.href} />}><span className="text-muted-foreground">All {rows.length} {n.label.toLowerCase()}</span></SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ) : null}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {site.links.length ? <SidebarGroup>
          <SidebarGroupLabel>Links</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {site.links.map((l) => (
                <SidebarMenuItem key={l.href}>
                  <SidebarMenuButton tooltip={l.label} render={<a href={l.href} target="_blank" rel="noreferrer" />}><ArrowSquareOutIcon /><span>{l.label}</span></SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup> : null}
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-1.5 group-data-[collapsible=icon]:hidden">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--brand-blue) text-white"><RobotIcon weight="fill" className="size-4" /></span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight"><span className="truncate text-sm font-medium">Treasurer</span><span className="truncate text-xs text-muted-foreground">AI agent, spends inside limits</span></span>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label="Presenter tools">
              <DotsThreeIcon weight="bold" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" className="min-w-48">
              {PRESENTER.map((l) => <DropdownMenuItem key={l.href} render={<Link href={l.href} />}>{l.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
