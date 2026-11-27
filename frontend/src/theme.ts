import { createTheme } from '@mui/material/styles';
import type {} from '@mui/x-data-grid/themeAugmentation';

export const studioTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#5E6AD2',
      light: '#7C86E3',
      dark: '#4752B5',
      contrastText: '#FAFAFA',
    },
    secondary: {
      main: '#38BDF8',
      contrastText: '#09090B',
    },
    success: {
      main: '#22C55E',
      light: '#4ADE80',
      dark: '#16A34A',
    },
    warning: {
      main: '#F59E0B',
      light: '#FBBF24',
      dark: '#D97706',
    },
    error: {
      main: '#F43F5E',
      light: '#FB7185',
      dark: '#E11D48',
    },
    background: {
      default: '#09090B',
      paper: '#111114',
    },
    text: {
      primary: '#FAFAFA',
      secondary: '#A1A1AA',
      disabled: '#52525B',
    },
    divider: 'rgba(255, 255, 255, 0.08)',
  },
  shape: {
    borderRadius: 6,
  },
  typography: {
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    h4: {
      fontSize: '1.375rem',
      fontWeight: 600,
      letterSpacing: '-0.02em',
      lineHeight: 1.3,
    },
    h5: {
      fontSize: '1.125rem',
      fontWeight: 600,
      letterSpacing: '-0.015em',
      lineHeight: 1.35,
    },
    h6: {
      fontSize: '0.9375rem',
      fontWeight: 600,
      letterSpacing: '-0.01em',
    },
    subtitle2: {
      fontSize: '0.8125rem',
      fontWeight: 500,
      color: '#A1A1AA',
    },
    body1: {
      fontSize: '0.875rem',
      lineHeight: 1.5,
    },
    body2: {
      fontSize: '0.8125rem',
      lineHeight: 1.5,
    },
    caption: {
      fontSize: '0.75rem',
      color: '#A1A1AA',
    },
    button: {
      textTransform: 'none',
      fontWeight: 500,
      fontSize: '0.8125rem',
      letterSpacing: '-0.005em',
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: '#09090B',
          color: '#FAFAFA',
        },
      },
    },
    MuiPaper: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          backgroundColor: '#111114',
          border: '1px solid rgba(255, 255, 255, 0.08)',
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          backgroundColor: '#111114',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 8,
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
        disableRipple: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 6,
          padding: '6px 12px',
          minHeight: 32,
          transition: 'background-color 120ms ease, border-color 120ms ease, color 120ms ease',
          '&:focus-visible': {
            outline: '2px solid #5E6AD2',
            outlineOffset: 2,
          },
        },
        containedPrimary: {
          backgroundColor: '#FAFAFA',
          color: '#09090B',
          fontWeight: 600,
          '&:hover': {
            backgroundColor: '#E4E4E7',
          },
          '&.Mui-disabled': {
            backgroundColor: 'rgba(255,255,255,0.12)',
            color: 'rgba(255,255,255,0.4)',
          },
        },
        outlined: {
          borderColor: 'rgba(255, 255, 255, 0.12)',
          color: '#E4E4E7',
          '&:hover': {
            borderColor: 'rgba(255, 255, 255, 0.24)',
            backgroundColor: 'rgba(255, 255, 255, 0.04)',
          },
        },
        text: {
          color: '#A1A1AA',
          '&:hover': {
            color: '#FAFAFA',
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
          },
        },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: {
          backgroundColor: '#0D0D10',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 6,
          padding: 2,
          gap: 2,
        },
      },
    },
    MuiToggleButton: {
      defaultProps: {
        disableRipple: true,
      },
      styleOverrides: {
        root: {
          border: 'none',
          borderRadius: '4px !important',
          padding: '4px 10px',
          fontSize: '0.75rem',
          fontWeight: 500,
          color: '#A1A1AA',
          textTransform: 'none',
          '&:hover': {
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            color: '#FAFAFA',
          },
          '&.Mui-selected': {
            backgroundColor: '#1E1E24',
            color: '#FAFAFA',
            '&:hover': {
              backgroundColor: '#25252D',
            },
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 5,
          fontWeight: 500,
          fontSize: '0.75rem',
          height: 24,
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        size: 'small',
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: '#0D0D10',
          borderRadius: 6,
          fontSize: '0.8125rem',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(255, 255, 255, 0.1)',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(255, 255, 255, 0.2)',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#5E6AD2',
            borderWidth: 1,
          },
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          backgroundColor: '#0D0D10',
          borderLeft: '1px solid rgba(255, 255, 255, 0.1)',
          backgroundImage: 'none',
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          backgroundColor: '#18181D',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          color: '#FAFAFA',
          fontSize: '0.75rem',
          borderRadius: 6,
        },
      },
    },
    MuiDataGrid: {
      styleOverrides: {
        root: {
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 8,
          backgroundColor: '#111114',
          fontSize: '0.8125rem',
          '--DataGrid-containerBackground': '#0D0D10',
          '--DataGrid-rowBorderColor': 'rgba(255, 255, 255, 0.06)',
        },
        columnHeaders: {
          backgroundColor: '#0D0D10',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        },
        columnHeaderTitle: {
          fontSize: '0.72rem',
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: '#A1A1AA',
        },
        row: {
          cursor: 'pointer',
          transition: 'background-color 100ms ease',
          '&:hover': {
            backgroundColor: 'rgba(255, 255, 255, 0.035)',
          },
        },
        cell: {
          borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
          display: 'flex',
          alignItems: 'center',
          '&:focus, &:focus-within': {
            outline: 'none',
          },
        },
        footerContainer: {
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          backgroundColor: '#0D0D10',
        },
      },
    },
  },
});
