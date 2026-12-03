import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { FinalVideoReviewer } from '../components/video/FinalVideoReviewer';
import { Sidebar } from '../components/Sidebar';

describe('Burma Gameplay Creator Core Components', () => {
  it('renders FinalVideoReviewer correctly with Burmese label', () => {
    render(<FinalVideoReviewer />);
    expect(screen.getByText(/နောက်ဆုံးဗီဒီယို သုံးသပ်စစ်ဆေးသူ/i)).toBeDefined();
    expect(screen.getByText(/ဗီဒီယိုဖိုင် တင်သွင်းရန်/i)).toBeDefined();
  });

  it('renders Sidebar with navigation options', () => {
    const mockSelect = () => {};
    render(<Sidebar activeSection="reviewer" onSelectSection={mockSelect} />);
    expect(screen.getByText(/MY GAMING AI/i)).toBeDefined();
    expect(screen.getByText(/နောက်ဆုံးဗီဒီယို သုံးသပ်ချက်/i)).toBeDefined();
  });
});
